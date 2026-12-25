use crate::engine::SnifferSlot;
use futures::{FutureExt, SinkExt, StreamExt};
use meow_common::{ConnType, Metadata, Network};
use meow_dns::server::{DnsServer, LocalAnswer, LocalResponse};
use meow_tunnel::{udp::UdpFlushWatch, Tunnel};
use parking_lot::Mutex;
use std::collections::HashMap;
use std::io;
use std::net::SocketAddr;
use std::os::raw::c_void;
use std::panic::AssertUnwindSafe;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};
use tokio::io::AsyncReadExt;
use tokio::sync::{mpsc, Semaphore};
use tokio::task::JoinHandle;
use tracing::{debug, info, trace, warn};

/// Callback invoked whenever the lwIP userspace stack produces an egress IP packet.
pub type WritePacketFn = unsafe extern "C" fn(ctx: *mut c_void, data: *const u8, len: usize);

#[derive(Copy, Clone)]
struct EmitCtx(*mut c_void);
unsafe impl Send for EmitCtx {}
unsafe impl Sync for EmitCtx {}

struct EgressEmitter {
    ctx: EmitCtx,
    cb: WritePacketFn,
}

impl EgressEmitter {
    #[inline]
    fn emit(&self, packet: &[u8]) {
        unsafe { (self.cb)(self.ctx.0, packet.as_ptr(), packet.len()) };
    }
}

const TCP_FIRST_PAYLOAD_WAIT: Duration = Duration::from_millis(200);
const UDP_IDLE_TIMEOUT: Duration = Duration::from_secs(60);
const UDP_MAX_FLOWS: usize = if cfg!(target_os = "ios") { 256 } else { 1024 };
const UDP_FLOW_QUEUE: usize = 64;
const UDP_REPLY_QUEUE: usize = 512;
const DNS_HIJACK_CONCURRENCY: usize = 64;
const DATAGRAM_BUF: usize = 65535;

static RUNNING: AtomicBool = AtomicBool::new(false);
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn ingress_slot() -> &'static Mutex<Option<mpsc::Sender<Vec<u8>>>> {
    static S: OnceLock<Mutex<Option<mpsc::Sender<Vec<u8>>>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

fn run_handle_slot() -> &'static Mutex<Option<JoinHandle<()>>> {
    static S: OnceLock<Mutex<Option<JoinHandle<()>>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

pub fn is_running() -> bool {
    RUNNING.load(Ordering::Acquire)
}

pub fn ingest(packet: &[u8]) -> bool {
    if !RUNNING.load(Ordering::Relaxed) {
        return false;
    }
    let tx = ingress_slot().lock().clone();
    let Some(tx) = tx else {
        return false;
    };
    tx.try_send(packet.to_vec()).is_ok()
}

pub fn start(
    tunnel: Tunnel,
    sniffer: SnifferSlot,
    ctx: *mut c_void,
    cb: WritePacketFn,
) -> Result<(), String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("TUN stack already running".into());
    }

    let emitter = EgressEmitter {
        ctx: EmitCtx(ctx),
        cb,
    };
    let my_gen = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let (ingress_tx, ingress_rx) = mpsc::channel::<Vec<u8>>(512);
    *ingress_slot().lock() = Some(ingress_tx);

    let prev = run_handle_slot().lock().take();
    let rt = crate::tun_runtime();
    let handle = rt.spawn(async move {
        if let Some(prev) = prev {
            let _ = tokio::time::timeout(Duration::from_secs(5), prev).await;
        }
        if let Err(e) = run_lwip_tun(tunnel, sniffer, ingress_rx, emitter).await {
            warn!("lwIP TUN loop exited with error: {e}");
        }
        if GENERATION.load(Ordering::SeqCst) == my_gen {
            ingress_slot().lock().take();
            RUNNING.store(false, Ordering::SeqCst);
        }
        info!("lwIP TUN loop stopped (gen {my_gen})");
    });

    *run_handle_slot().lock() = Some(handle);
    Ok(())
}

pub fn stop_blocking() {
    RUNNING.store(false, Ordering::SeqCst);
    ingress_slot().lock().take();

    let Some(handle) = run_handle_slot().lock().take() else {
        return;
    };
    let _ = crate::tun_runtime().block_on(async {
        let _ = tokio::time::timeout(Duration::from_secs(5), handle).await;
    });
}

async fn abort_and_join(handle: JoinHandle<()>) {
    handle.abort();
    let _ = handle.await;
}

async fn run_lwip_tun(
    tunnel: Tunnel,
    sniffer: SnifferSlot,
    mut ingress_rx: mpsc::Receiver<Vec<u8>>,
    emitter: EgressEmitter,
) -> io::Result<()> {
    let (mut stack, mut tcp_listener, udp_socket) =
        lwip::NetStack::with_buffer_size(1024, 256).map_err(|e| io::Error::other(e.to_string()))?;

    let mut core_done = stack.core_done();
    let (udp_write, mut udp_read) = udp_socket.split();

    let (stack_ingress_tx, mut stack_ingress_rx) = mpsc::channel::<Vec<u8>>(512);
    let (egress_tx, mut egress_rx) = mpsc::channel::<Vec<u8>>(1024);

    // Single-owner lwIP stack driver (ingress + egress on one task).
    let stack_handle = tokio::spawn(async move {
        loop {
            tokio::select! {
                pkt = stack_ingress_rx.recv() => {
                    match pkt {
                        Some(frame) => {
                            if let Err(e) = stack.send(frame).await {
                                debug!("lwip stack send error (dropped): {e}");
                            }
                        }
                        None => break,
                    }
                }
                pkt = stack.next() => {
                    match pkt {
                        Some(Ok(frame)) => {
                            let _ = egress_tx.try_send(frame);
                        }
                        Some(Err(e)) => {
                            debug!("lwip stack recv error (ignored): {e}");
                        }
                        None => break,
                    }
                }
            }
        }
    });

    // Egress callback pump (Swift packetFlow.writePackets).
    let egress_handle = tokio::spawn(async move {
        while let Some(pkt) = egress_rx.recv().await {
            emitter.emit(&pkt);
        }
    });

    // TCP accept loop -> direct in-process meow_tunnel::tcp::handle_tcp_stream.
    let engine_rt = crate::engine_runtime().handle().clone();
    let tcp_tunnel = tunnel.clone();
    let tcp_sniffer = Arc::clone(&sniffer);
    let tcp_handle = tokio::spawn(async move {
        while let Some((stream, src, dst)) = tcp_listener.next().await {
            if dst.port() == 53 {
                // DNS over TCP inside TUN is served via meow-dns directly.
                let resolver_slot = tcp_tunnel.resolver_slot();
                let budget = Arc::new(Semaphore::new(16));
                engine_rt.spawn(async move {
                    let _ = meow_dns::server::serve_tcp_stream(stream, resolver_slot, budget).await;
                });
                continue;
            }
            let tunnel = tcp_tunnel.clone();
            let sniffer = Arc::clone(&tcp_sniffer);
            engine_rt.spawn(async move {
                handle_tcp_flow(tunnel, sniffer, stream, src, dst).await;
            });
        }
    });

    // UDP pump -> inline DNS hijack on :53 + bounded per-flow direct UDP relay.
    let udp_tunnel = tunnel.clone();
    let udp_handle = tokio::spawn(async move {
        let (reply_tx, mut reply_rx) = mpsc::channel::<(Vec<u8>, SocketAddr, SocketAddr)>(UDP_REPLY_QUEUE);
        let reply_pump = tokio::spawn(async move {
            while let Some((payload, from_addr, to_addr)) = reply_rx.recv().await {
                if let Err(e) = udp_write.send_to(&payload, &from_addr, &to_addr) {
                    debug!("lwip udp write error: {e}");
                }
            }
        });

        run_udp_loop(udp_tunnel, &mut udp_read, reply_tx).await;
        abort_and_join(reply_pump).await;
    });

    // Forward packets from NEPacketTunnelFlow into the stack driver until stopped.
    while let Some(pkt) = ingress_rx.recv().await {
        if stack_ingress_tx.try_send(pkt).is_err() {
            trace!("lwip stack ingress saturated, dropping frame");
        }
    }

    // Deterministic teardown in order: stop ingress -> stop stack & flow tasks -> wait lwIP core_done -> stop egress callback.
    drop(stack_ingress_tx);
    abort_and_join(tcp_handle).await;
    abort_and_join(udp_handle).await;
    abort_and_join(stack_handle).await;
    let _ = tokio::time::timeout(Duration::from_secs(3), core_done.wait_for(|&done| done)).await;
    abort_and_join(egress_handle).await;

    Ok(())
}

async fn sniff_first_payload(stream: &mut lwip::TcpStream) -> Option<Vec<u8>> {
    let mut buf = vec![0u8; 4096];
    match tokio::time::timeout(TCP_FIRST_PAYLOAD_WAIT, stream.read(&mut buf)).await {
        Ok(Ok(0)) => None,
        Ok(Ok(n)) => {
            buf.truncate(n);
            Some(buf)
        }
        Ok(Err(_)) => None,
        // Server-speaks-first protocol (SMTP/SSH/etc.): proceed with empty prefix.
        Err(_) => Some(Vec::new()),
    }
}

async fn handle_tcp_flow(
    tunnel: Tunnel,
    sniffer_slot: SnifferSlot,
    mut stream: lwip::TcpStream,
    src: SocketAddr,
    dst: SocketAddr,
) {
    let Some(mut prefix) = sniff_first_payload(&mut stream).await else {
        trace!("tun TCP {src} -> {dst} closed before payload");
        return;
    };

    let mut metadata = Metadata {
        network: Network::Tcp,
        conn_type: ConnType::Tun,
        src_ip: Some(src.ip()),
        src_port: src.port(),
        dst_ip: Some(dst.ip()),
        dst_port: dst.port(),
        in_name: "tun".into(),
        local_origin: true,
        ..Default::default()
    };

    let sniffer = Arc::clone(&*sniffer_slot.read());
    if sniffer.is_enabled() {
        tunnel.inner().prefill_inbound_host(&mut metadata);
        if !prefix.is_empty() {
            sniffer.sniff_bytes(&prefix, &mut metadata);
        }
    }

    meow_tunnel::tcp::handle_tcp_stream(tunnel.inner(), &mut stream, metadata, &mut prefix).await;
}

type FlowKey = (SocketAddr, SocketAddr);

struct UdpFlowEntry {
    tx: mpsc::Sender<Vec<u8>>,
    last_activity: Arc<AtomicU64>,
}

fn monotonic_ms() -> u64 {
    static EPOCH: OnceLock<Instant> = OnceLock::new();
    EPOCH.get_or_init(Instant::now).elapsed().as_millis() as u64
}

async fn run_udp_loop(
    tunnel: Tunnel,
    udp_read: &mut lwip::UdpRecvHalf,
    reply_tx: mpsc::Sender<(Vec<u8>, SocketAddr, SocketAddr)>,
) {
    let hijack_sem = Arc::new(Semaphore::new(DNS_HIJACK_CONCURRENCY));
    let mut flows: HashMap<FlowKey, UdpFlowEntry> = HashMap::new();
    let engine_rt = crate::engine_runtime().handle().clone();
    let mut sweep_counter: u32 = 0;

    while let Some((data, src, dst)) = udp_read.next().await {
        // Intercept UDP/53 DNS queries directly into meow-dns (fake-IP + rules + upstream DoH/DoT).
        if dst.port() == 53 {
            let resolver = tunnel.resolver();
            match DnsServer::try_answer_local(&data, &resolver) {
                LocalAnswer::Answer(LocalResponse { response, hook }) => {
                    if let Some(work) = hook {
                        if let Ok(permit) = Arc::clone(&hijack_sem).try_acquire_owned() {
                            let rtx = reply_tx.clone();
                            engine_rt.spawn_blocking(move || {
                                let _permit = permit;
                                work.run();
                                let _ = rtx.try_send((response, dst, src));
                            });
                        }
                    } else {
                        let _ = reply_tx.try_send((response, dst, src));
                    }
                    continue;
                }
                LocalAnswer::Drop => continue,
                LocalAnswer::Upstream => {}
            }

            if let Ok(permit) = Arc::clone(&hijack_sem).try_acquire_owned() {
                let rtx = reply_tx.clone();
                engine_rt.spawn(async move {
                    let _permit = permit;
                    let outcome = AssertUnwindSafe(DnsServer::handle_query(&data, &resolver))
                        .catch_unwind()
                        .await;
                    if let Ok(Ok(response)) = outcome {
                        let _ = rtx.try_send((response, dst, src));
                    }
                });
            }
            continue;
        }

        let key = (src, dst);
        if let Some(entry) = flows.get(&key) {
            if !entry.tx.is_closed() {
                entry.last_activity.store(monotonic_ms(), Ordering::Relaxed);
                let _ = entry.tx.try_send(data);
                continue;
            }
            flows.remove(&key);
        }

        // Drop unmapped fake-IP UDP traffic before creating a flow.
        let mut probe = Metadata {
            network: Network::Udp,
            dst_ip: Some(dst.ip()),
            dst_port: dst.port(),
            ..Default::default()
        };
        if matches!(
            tunnel.inner().pre_handle_metadata(&mut probe),
            meow_tunnel::PreHandleVerdict::Drop
        ) {
            continue;
        }

        sweep_counter = sweep_counter.wrapping_add(1);
        if sweep_counter % 128 == 0 || flows.len() >= UDP_MAX_FLOWS {
            flows.retain(|_, e| !e.tx.is_closed());
            if flows.len() >= UDP_MAX_FLOWS {
                if let Some(oldest) = flows
                    .iter()
                    .min_by_key(|(_, e)| e.last_activity.load(Ordering::Relaxed))
                    .map(|(k, _)| *k)
                {
                    flows.remove(&oldest);
                }
            }
        }

        let (tx, rx) = mpsc::channel(UDP_FLOW_QUEUE);
        let _ = tx.try_send(data);
        let last_activity = Arc::new(AtomicU64::new(monotonic_ms()));
        let flush = tunnel.inner().udp_flush_watch();

        let flow_tunnel = tunnel.clone();
        let flow_reply_tx = reply_tx.clone();
        let flow_activity = Arc::clone(&last_activity);
        engine_rt.spawn(async move {
            run_udp_flow(flow_tunnel, src, dst, rx, flow_reply_tx, flush, flow_activity).await;
        });

        flows.insert(key, UdpFlowEntry { tx, last_activity });
    }
}

async fn run_udp_flow(
    tunnel: Tunnel,
    src: SocketAddr,
    dst: SocketAddr,
    mut rx: mpsc::Receiver<Vec<u8>>,
    reply_tx: mpsc::Sender<(Vec<u8>, SocketAddr, SocketAddr)>,
    mut flush: UdpFlushWatch,
    last_activity: Arc<AtomicU64>,
) {
    if flush.is_flushed() {
        return;
    }

    let mut metadata = Metadata {
        network: Network::Udp,
        conn_type: ConnType::Tun,
        src_ip: Some(src.ip()),
        src_port: src.port(),
        dst_ip: Some(dst.ip()),
        dst_port: dst.port(),
        in_name: "tun".into(),
        local_origin: true,
        ..Default::default()
    };

    let inner = tunnel.inner();
    if matches!(
        inner.pre_handle_metadata(&mut metadata),
        meow_tunnel::PreHandleVerdict::Drop
    ) {
        return;
    }

    inner.pre_resolve(&mut metadata).await;
    let Some(target) = inner.resolve_proxy_flow(&mut metadata).await else {
        return;
    };

    let conn = match tokio::select! {
        biased;
        () = flush.flushed() => return,
        res = target.adapter.dial_udp(&metadata) => res,
    } {
        Ok(c) => Arc::<dyn meow_common::ProxyPacketConn>::from(c),
        Err(e) => {
            debug!("tun UDP dial_udp {src} -> {dst} failed: {e}");
            return;
        }
    };

    let dst_addr = metadata
        .dst_ip
        .map(|ip| SocketAddr::new(ip, metadata.dst_port))
        .unwrap_or(dst);

    let read_conn = Arc::clone(&conn);
    let read_activity = Arc::clone(&last_activity);
    let mut reader = tokio::spawn(async move {
        let mut buf = vec![0u8; DATAGRAM_BUF];
        loop {
            match tokio::time::timeout(UDP_IDLE_TIMEOUT, read_conn.read_packet(&mut buf)).await {
                Ok(Ok((n, _from))) => {
                    if n == 0 {
                        continue;
                    }
                    if reply_tx.try_send((buf[..n].to_vec(), dst, src)).is_ok() {
                        read_activity.store(monotonic_ms(), Ordering::Relaxed);
                    }
                }
                _ => break,
            }
        }
    });

    loop {
        tokio::select! {
            biased;
            () = flush.flushed() => break,
            _ = &mut reader => break,
            pkt = tokio::time::timeout(UDP_IDLE_TIMEOUT, rx.recv()) => {
                match pkt {
                    Ok(Some(payload)) => {
                        if conn.write_packet(&payload, &dst_addr).await.is_err() {
                            break;
                        }
                        last_activity.store(monotonic_ms(), Ordering::Relaxed);
                    }
                    _ => break,
                }
            }
        }
    }

    reader.abort();
    let _ = conn.close();
}
