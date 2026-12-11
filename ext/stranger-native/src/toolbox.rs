use crate::mihomo_client;
use crate::models::AppSettings;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IpEndpointInfo {
    pub ip: String,
    pub country: String,
    pub city: String,
    pub isp: String,
    pub latency_ms: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteProbeItem {
    pub name: String,
    pub url: String,
    pub category: String,
    pub ok: bool,
    pub status: u16,
    pub latency_ms: u64,
    pub error: Option<String>,
}

fn fetch_ip_info(proxy: Option<&str>) -> IpEndpointInfo {
    let start = Instant::now();
    let mut builder = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(5))
        .timeout_read(Duration::from_secs(6));
    if let Some(p) = proxy {
        if let Ok(prx) = ureq::Proxy::new(p) {
            builder = builder.proxy(prx);
        }
    }
    let agent = builder.build();

    let res = agent
        .get("https://ipwho.is/")
        .set("User-Agent", "Stranger/1.0")
        .call();

    let latency_ms = start.elapsed().as_millis() as u64;
    match res {
        Ok(resp) => match resp.into_json::<Value>() {
            Ok(v) => IpEndpointInfo {
                ip: v.get("ip").and_then(|x| x.as_str()).unwrap_or("-").into(),
                country: v
                    .get("country")
                    .and_then(|x| x.as_str())
                    .unwrap_or("-")
                    .into(),
                city: v.get("city").and_then(|x| x.as_str()).unwrap_or("-").into(),
                isp: v
                    .get("connection")
                    .and_then(|c| c.get("isp"))
                    .and_then(|x| x.as_str())
                    .unwrap_or("-")
                    .into(),
                latency_ms,
                error: None,
            },
            Err(e) => IpEndpointInfo {
                ip: "-".into(),
                country: "-".into(),
                city: "-".into(),
                isp: "-".into(),
                latency_ms,
                error: Some(e.to_string()),
            },
        },
        Err(e) => IpEndpointInfo {
            ip: "-".into(),
            country: "-".into(),
            city: "-".into(),
            isp: "-".into(),
            latency_ms,
            error: Some(e.to_string()),
        },
    }
}

pub fn check_ip(settings: &AppSettings) -> Value {
    let proxy_url = format!("http://127.0.0.1:{}", settings.mixed_port);
    let h1 = std::thread::spawn(|| fetch_ip_info(None));
    let h2 = std::thread::spawn(move || fetch_ip_info(Some(&proxy_url)));
    let direct = h1.join().unwrap_or(IpEndpointInfo {
        ip: "-".into(),
        country: "-".into(),
        city: "-".into(),
        isp: "-".into(),
        latency_ms: 0,
        error: Some("thread failed".into()),
    });
    let proxied = h2.join().unwrap_or(IpEndpointInfo {
        ip: "-".into(),
        country: "-".into(),
        city: "-".into(),
        isp: "-".into(),
        latency_ms: 0,
        error: Some("thread failed".into()),
    });
    json!({
        "direct": direct,
        "proxied": proxied,
    })
}

pub fn dns_query(settings: &AppSettings, name: &str, record_type: &str) -> Result<Value, String> {
    let start = Instant::now();
    let encoded = mihomo_client::percent_encode(name.trim());
    let rtype = if record_type.is_empty() { "A" } else { record_type };
    let path = format!("/dns/query?name={encoded}&type={rtype}");
    let data = mihomo_client::get_json(settings, &path, 6)?;
    let elapsed = start.elapsed().as_millis() as u64;
    Ok(json!({
        "domain": name.trim(),
        "type": rtype,
        "latencyMs": elapsed,
        "response": data,
    }))
}

pub fn probe_sites(settings: &AppSettings, use_proxy: bool) -> Vec<SiteProbeItem> {
    let targets = vec![
        ("Google", "https://www.gstatic.com/generate_204", "基础连通"),
        ("GitHub", "https://api.github.com", "开发服务"),
        ("YouTube", "https://www.youtube.com/generate_204", "流媒体"),
        ("OpenAI", "https://api.openai.com/v1/models", "AI 服务"),
        ("Claude", "https://claude.ai/favicon.ico", "AI 服务"),
        ("Netflix", "https://www.netflix.com/title/81280792", "流媒体"),
        ("Telegram", "https://core.telegram.org", "即时通讯"),
        ("Apple", "https://captive.apple.com/hotspot-detect.html", "直连基准"),
    ];

    let proxy_url = if use_proxy {
        Some(format!("http://127.0.0.1:{}", settings.mixed_port))
    } else {
        None
    };

    let handles: Vec<_> = targets
        .into_iter()
        .map(|(name, url, category)| {
            let p_url = proxy_url.clone();
            std::thread::spawn(move || {
                let start = Instant::now();
                let mut builder = ureq::AgentBuilder::new()
                    .timeout_connect(Duration::from_secs(5))
                    .timeout_read(Duration::from_secs(6));
                if let Some(p) = &p_url {
                    if let Ok(prx) = ureq::Proxy::new(p) {
                        builder = builder.proxy(prx);
                    }
                }
                let agent = builder.build();
                let resp = agent.get(url).set("User-Agent", "Stranger/1.0").call();
                let latency_ms = start.elapsed().as_millis() as u64;
                match resp {
                    Ok(r) => SiteProbeItem {
                        name: name.into(),
                        url: url.into(),
                        category: category.into(),
                        ok: true,
                        status: r.status(),
                        latency_ms,
                        error: None,
                    },
                    Err(ureq::Error::Status(code, _)) => SiteProbeItem {
                        name: name.into(),
                        url: url.into(),
                        category: category.into(),
                        // 401/403 on API endpoints like OpenAI still proves network reachability
                        ok: code < 500,
                        status: code,
                        latency_ms,
                        error: None,
                    },
                    Err(e) => SiteProbeItem {
                        name: name.into(),
                        url: url.into(),
                        category: category.into(),
                        ok: false,
                        status: 0,
                        latency_ms,
                        error: Some(e.to_string()),
                    },
                }
            })
        })
        .collect();

    handles
        .into_iter()
        .filter_map(|h| h.join().ok())
        .collect()
}