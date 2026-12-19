import { batch, cleanup, Clipboard, computed, effect, Notifications, platform, setColorScheme, signal } from "nsh";
import { setLocale, t } from "nsh/i18n";
import { api, formatBytes, formatSpeed } from "../api/native";
import type {
  AppSettings,
  ConnectionItem,
  CoreStatus,
  DnsOverrideConfig,
  LanguageChoice,
  OutboundMode,
  OverrideMeta,
  ProfileMeta,
  ProxyProviderItem,
  RawProxyNode,
  RuleItem,
  RuleProviderItem,
  TabId,
  TelemetrySnapshot,
  TrafficAlertItem,
  TrafficMonitorConfig,
} from "../types";

export interface ToastNotice {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
}

const DEFAULT_STATUS: CoreStatus = {
  running: false,
  controllerReachable: false,
  coreVersion: null,
  platform: "macos",
  vpnOnDemand: false,
  controllerUrl: "http://127.0.0.1:9090",
  mode: "rule",
  vpnStatus: "disconnected",
  dataDir: "",
  lastError: null,
};

export const DEFAULT_TRAFFIC_MONITOR: TrafficMonitorConfig = {
  enabled: true,
  proxyOnly: true,
  windowSecs: 60,
  thresholdMb: 50,
  cooldownMins: 60,
  notifySystem: true,
  ignoredKeys: [],
};

const DEFAULT_SETTINGS: AppSettings = {
  controllerPort: 9090,
  controllerSecret: "",
  mixedPort: 7890,
  httpPort: 0,
  socksPort: 0,
  authentication: [],
  allowLan: false,
  ipv6: true,
  unifiedDelay: true,
  snifferEnabled: true,
  geoAutoUpdate: true,
  geoUpdateInterval: 168,
  geoxUrl: { mmdb: "", geoip: "", geosite: "", asn: "" },
  findProcessMode: "strict",
  tunExcludedRoutes: [],
  autoCloseConnections: true,
  startMinimized: false,
  closeToTray: true,
  trafficMonitor: DEFAULT_TRAFFIC_MONITOR,
  dnsOverrideEnabled: false,
  dnsOverride: {
    enhancedMode: "fake-ip",
    fakeIpRange: "198.18.0.1/16",
    ipv6: false,
    useHosts: true,
    defaultNameserver: ["223.5.5.5", "119.29.29.29"],
    nameserver: ["https://doh.pub/dns-query", "https://dns.alidns.com/dns-query"],
    fallback: ["https://1.1.1.1/dns-query", "https://dns.google/dns-query"],
    fakeIpFilter: ["*.lan", "*.local", "+.msftconnecttest.com", "localhost.ptlogin2.qq.com"],
  },
  outboundMode: "rule",
  logLevel: "info",
  logMaxEntries: 1000,
  logMaxDiskMb: 4,
  vpnOnDemand: false,
  theme: "system",
  language: "system",
  coreRepo: "meritozh/stranger-core",
  latencyTestUrl: "https://www.gstatic.com/generate_204",
};

const DEFAULT_TELEMETRY: TelemetrySnapshot = {
  up: 0,
  down: 0,
  upTotal: 0,
  downTotal: 0,
  memory: 0,
  activeConnections: 0,
  history: [],
  logs: [],
  trafficAlertCount: 0,
  latestAlertId: null,
};

/**
 * iOS NEPacketTunnelProvider runs inside a strict app sandbox and cannot inspect
 * other apps' process names; automatically disable By-Process / PROCESS-NAME UI on iOS.
 */
export const isIOS = platform.os === "ios";
export const supportsProcessRouting = platform.os !== "ios";

export const activeTab = signal<TabId>("dashboard");
export const trafficSubTab = signal<"ranking" | "connections">("ranking");
export const coreStatus = signal<CoreStatus>(DEFAULT_STATUS, {
  equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
});
export const appSettings = signal<AppSettings>(DEFAULT_SETTINGS);
export const telemetry = signal<TelemetrySnapshot>(DEFAULT_TELEMETRY);

export const profiles = signal<ProfileMeta[]>([]);
export const activeProfileId = signal<string | null>(null);
export const overrides = signal<OverrideMeta[]>([]);

export const proxiesMap = signal<Record<string, RawProxyNode>>({});
export const proxyProviders = signal<Record<string, ProxyProviderItem>>({});
export const proxiesSource = signal<"live" | "config">("config");
export const delayOverrides = signal<Record<string, number>>({});

export const connections = signal<ConnectionItem[]>([]);
export const connectionsPaused = signal(false);
export const connectionsTotals = signal<{ up: number; down: number }>({ up: 0, down: 0 });

export const rules = signal<RuleItem[]>([]);
export const ruleProviders = signal<Record<string, RuleProviderItem>>({});
export const rulesSource = signal<"live" | "config">("config");

export const trafficAlerts = signal<TrafficAlertItem[]>([]);
export const trafficAlertCount = signal(0);

export type CoreTransition = "starting" | "stopping" | null;

export const busyAction = signal<string | null>(null);
export const corePendingAction = signal<CoreTransition>(null);
export const coreTransition = computed<CoreTransition>(() => {
  const pending = corePendingAction();
  if (pending) return pending;
  const vpn = coreStatus().vpnStatus;
  if (vpn === "connecting" || vpn === "reasserting") return "starting";
  if (vpn === "disconnecting") return "stopping";
  return null;
});
export const isCoreBusy = computed(() => coreTransition() !== null);
export const toastNotice = signal<ToastNotice | null>(null);

let coreStatusEpoch = 0;
let toastSeq = 1;
let toastTimer: number | undefined;
let lastNotifiedAlertId: string | null = null;
let openTrafficNavigator: (() => void) | null = null;

export function registerTrafficNavigator(fn: () => void) {
  openTrafficNavigator = fn;
}

export function alertKindLabel(kind: TrafficAlertItem["kind"]): string {
  switch (kind) {
    case "domestic_streaming_proxied":
      return t("traffic.alertKindDomesticStreaming");
    case "overseas_streaming_match":
      return t("traffic.alertKindOverseasStreamingMatch");
    case "match_proxy_high_traffic":
      return t("traffic.alertKindMatchProxy");
    default:
      return t("traffic.alertKindSustainedHigh");
  }
}

async function maybePushSystemNotification(alert: TrafficAlertItem) {
  const monitorCfg = appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR;
  if (!monitorCfg.notifySystem) return;
  try {
    const perm = await Notifications.permission();
    if (perm !== "granted") return;
    await Notifications.show({
      id: `traffic-alert-${alert.entityKey}`,
      title: `${t("traffic.notifyTitle")} · ${alert.titleTarget}`,
      body: `${alertKindLabel(alert.kind)} · ${t("traffic.alertWindowMeta", {
        secs: alert.windowSecs,
        bytes: formatBytes(alert.windowBytes),
        speed: formatSpeed(alert.avgBps),
        rule: alert.rule || "MATCH",
        policy: alert.policy || "DIRECT",
      })}`,
    });
  } catch {
    // Notifications may be unavailable on unsigned macOS dev bundles or headless tests
  }
}

export async function requestTrafficNotificationPermission() {
  try {
    const perm = await Notifications.permission();
    if (perm === "default") {
      await Notifications.requestPermission();
    }
  } catch {
    // ignore unsupported environment
  }
}

export async function refreshTrafficAlerts(notifyNew = false) {
  try {
    const res = await api.listTrafficAlerts();
    const list = res.alerts ?? [];
    batch(() => {
      trafficAlerts.set(list);
      trafficAlertCount.set(res.unreadCount ?? list.length);
    });
    const newest = list[0];
    if (newest) {
      if (notifyNew && lastNotifiedAlertId !== null && newest.id !== lastNotifiedAlertId) {
        void maybePushSystemNotification(newest);
      }
      lastNotifiedAlertId = newest.id;
    } else {
      lastNotifiedAlertId = null;
    }
  } catch {
    // ignore transient poll failures
  }
}

export async function dismissTrafficAlert(params: { id?: string; all?: boolean }) {
  try {
    const res = await api.dismissTrafficAlert(params);
    batch(() => {
      trafficAlerts.set(res.alerts ?? []);
      trafficAlertCount.set(res.unreadCount ?? 0);
    });
  } catch (err) {
    showToast(String(err), "error");
  }
}

export async function ignoreTrafficAlertKey(key: string, label?: string) {
  try {
    const res = await api.ignoreTrafficAlertKey(key);
    batch(() => {
      appSettings.set(res.settings);
      trafficAlerts.set(res.alerts ?? []);
      trafficAlertCount.set(res.unreadCount ?? 0);
    });
    showToast(t("traffic.alertIgnoredToast", { target: label || key }), "info");
  } catch (err) {
    showToast(String(err), "error");
  }
}

export async function unignoreTrafficAlertKey(key: string) {
  try {
    const res = await api.unignoreTrafficAlertKey(key);
    appSettings.set(res.settings);
    showToast(t("traffic.alertUnignoredToast", { target: key }), "info");
  } catch (err) {
    showToast(String(err), "error");
  }
}

export async function applyTrafficRule(rule: string, alertId?: string): Promise<boolean> {
  try {
    const res = await api.applyTrafficRule(rule, alertId);
    batch(() => {
      overrides.set(res.overrides ?? []);
      trafficAlerts.set(res.alerts ?? []);
      trafficAlertCount.set(res.unreadCount ?? 0);
    });
    void refreshRules();
    showToast(t("traffic.ruleApplied", { rule: res.rule || rule }), "success");
    return true;
  } catch (err) {
    showToast(t("traffic.ruleApplyFailed", { err: String(err) }), "error");
    return false;
  }
}

export function applyLanguage(lang: LanguageChoice) {
  setLocale(lang === "system" ? null : lang);
}

export function showToast(message: string, tone: ToastNotice["tone"] = "info") {
  const id = toastSeq++;
  toastNotice.set({ id, message, tone });
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toastNotice()?.id === id) {
      toastNotice.set(null);
    }
  }, 3400);
}

export async function refreshStatusAndSettings() {
  try {
    const [cfg, profRes, ovrRes] = await Promise.all([
      api.getSettings(),
      api.listProfiles(),
      api.listOverrides(),
    ]);
    batch(() => {
      appSettings.set(cfg);
      profiles.set(profRes.profiles);
      activeProfileId.set(profRes.activeProfileId ?? profRes.profiles[0]?.id ?? null);
      overrides.set(ovrRes.overrides);
    });
    setColorScheme(cfg.theme);
    applyLanguage(cfg.language ?? "system");
    const statusEpoch = coreStatusEpoch;
    const st = await api.status();
    if (statusEpoch === coreStatusEpoch) {
      coreStatus.set(st);
    }
    await Promise.all([refreshProxies(), refreshRules(), refreshTrafficAlerts(false)]);
  } catch (err) {
    showToast(t("toast.initFailed", { err: String(err) }), "error");
  }
}

export async function refreshProxies() {
  try {
    const res = await api.listProxies();
    batch(() => {
      proxiesMap.set(res.proxies ?? {});
      proxyProviders.set(res.providers ?? {});
      proxiesSource.set(res.source ?? "config");
    });
  } catch {
    // Keep existing view if config cannot be parsed
  }
}

export async function refreshConnections(force = false) {
  if (connectionsPaused() && !force) return;
  try {
    const res = await api.listConnections();
    batch(() => {
      connections.set(res.connections ?? []);
      connectionsTotals.set({
        up: res.uploadTotal ?? 0,
        down: res.downloadTotal ?? 0,
      });
    });
  } catch {
    connections.set([]);
  }
}

export async function refreshRules() {
  try {
    const res = await api.listRules();
    batch(() => {
      rules.set(res.rules ?? []);
      ruleProviders.set(res.providers ?? {});
      rulesSource.set(res.source ?? "config");
    });
  } catch {
    rules.set([]);
  }
}

let lastConfigFingerprint: number | null = null;

export async function refreshTelemetry() {
  try {
    const statusEpoch = coreStatusEpoch;
    const [snap, st] = await Promise.all([api.telemetrySnapshot(), api.status()]);
    const nextCount = snap.trafficAlertCount ?? 0;
    const nextLatest = snap.latestAlertId ?? null;
    const shouldSyncAlerts =
      nextCount !== trafficAlertCount() ||
      (nextLatest !== null && nextLatest !== lastNotifiedAlertId);
    const nextFp = snap.configFingerprint ?? null;
    const configChangedExternally =
      nextFp !== null && lastConfigFingerprint !== null && nextFp !== lastConfigFingerprint;
    if (nextFp !== null) {
      lastConfigFingerprint = nextFp;
    }
    batch(() => {
      telemetry.set(snap);
      if (statusEpoch === coreStatusEpoch) {
        coreStatus.set(st);
      }
      trafficAlertCount.set(nextCount);
    });
    if (shouldSyncAlerts) {
      void refreshTrafficAlerts(true);
    }
    if (configChangedExternally) {
      void refreshStatusAndSettings();
    }
  } catch {
    // ignore transient poll failures
  }
}

const CORE_POLL_INTERVAL_MS = 250;
const CORE_START_TIMEOUT_MS = 20_000;
const CORE_STOP_TIMEOUT_MS = 15_000;
const CORE_START_UNOBSERVED_GRACE_MS = 2_500;
const CORE_STOP_CONTROLLER_GRACE_MS = 1_500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAppleTunnelPlatform(st: CoreStatus): boolean {
  return st.platform === "macos" || st.platform === "ios";
}

function isTunnelDisconnected(st: CoreStatus): boolean {
  return (
    st.vpnStatus === "disconnected" ||
    st.vpnStatus === "unconfigured" ||
    st.vpnStatus === "stopped"
  );
}

function isStartSettled(st: CoreStatus): boolean {
  if (st.vpnStatus === "connected" || st.vpnStatus === "running") return true;
  return !isAppleTunnelPlatform(st);
}

function isStopSettled(st: CoreStatus): boolean {
  if (!st.running && !st.controllerReachable && isTunnelDisconnected(st)) {
    return true;
  }
  return !isAppleTunnelPlatform(st);
}

function setAuthoritativeCoreStatus(st: CoreStatus) {
  coreStatusEpoch += 1;
  coreStatus.set(st);
}

async function waitForCoreTransition(
  action: "starting" | "stopping",
  initial: CoreStatus,
): Promise<CoreStatus> {
  let latest = initial;
  const startedAt = Date.now();

  if (action === "starting") {
    if (latest.lastError || isStartSettled(latest)) return latest;
    let sawTransitional =
      latest.vpnStatus === "connecting" || latest.vpnStatus === "reasserting";

    while (Date.now() - startedAt < CORE_START_TIMEOUT_MS) {
      await sleep(CORE_POLL_INTERVAL_MS);
      try {
        latest = await api.status();
        setAuthoritativeCoreStatus(latest);
      } catch {
        continue;
      }

      if (latest.vpnStatus === "connecting" || latest.vpnStatus === "reasserting") {
        sawTransitional = true;
        if (latest.lastError) return latest;
        continue;
      }
      if (isStartSettled(latest) || latest.lastError) {
        return latest;
      }
      if (sawTransitional && isTunnelDisconnected(latest)) {
        return latest;
      }
      if (!sawTransitional && Date.now() - startedAt >= CORE_START_UNOBSERVED_GRACE_MS) {
        return latest;
      }
    }
    return latest;
  }

  if (isStopSettled(latest)) return latest;
  let disconnectedAt: number | null = isTunnelDisconnected(latest) ? startedAt : null;

  while (Date.now() - startedAt < CORE_STOP_TIMEOUT_MS) {
    await sleep(CORE_POLL_INTERVAL_MS);
    try {
      latest = await api.status();
      setAuthoritativeCoreStatus(latest);
    } catch {
      continue;
    }

    if (isStopSettled(latest)) {
      return latest;
    }
    if (isTunnelDisconnected(latest)) {
      if (disconnectedAt === null) {
        disconnectedAt = Date.now();
      } else if (Date.now() - disconnectedAt >= CORE_STOP_CONTROLLER_GRACE_MS) {
        return latest;
      }
    } else {
      disconnectedAt = null;
    }
  }
  return latest;
}

export async function toggleCoreRunning() {
  if (isCoreBusy()) return;
  const currentlyRunning = coreStatus().running;
  const action: "starting" | "stopping" = currentlyRunning ? "stopping" : "starting";
  coreStatusEpoch += 1;
  corePendingAction.set(action);
  try {
    const initial =
      action === "stopping" ? await api.stopCore() : await api.startCore();
    setAuthoritativeCoreStatus(initial);
    const st = await waitForCoreTransition(action, initial);
    setAuthoritativeCoreStatus(st);

    if (action === "starting") {
      if (
        st.vpnStatus === "connected" ||
        st.vpnStatus === "running" ||
        (!isAppleTunnelPlatform(st) && st.running)
      ) {
        showToast(t("toast.coreStarted"), "success");
        await Promise.all([refreshProxies(), refreshRules(), refreshTelemetry()]);
      } else if (st.lastError) {
        showToast(st.lastError, "error");
      } else {
        showToast(t("toast.coreStartFailed"), "error");
      }
    } else {
      if (!st.running || isTunnelDisconnected(st)) {
        connections.set([]);
        await Promise.all([refreshProxies(), refreshRules()]);
        showToast(t("toast.coreStopped"), "info");
      } else {
        showToast(t("toast.coreStopFailed"), "error");
      }
    }
  } catch (err) {
    showToast(String(err), "error");
  } finally {
    corePendingAction.set(null);
  }
}

export async function switchOutboundMode(mode: OutboundMode) {
  try {
    const st = await api.setMode(mode);
    batch(() => {
      coreStatus.set(st);
      appSettings.update((s) => ({ ...s, outboundMode: mode }));
    });
    const modeLabel =
      mode === "global"
        ? t("mode.globalFull")
        : mode === "direct"
          ? t("mode.directFull")
          : t("mode.ruleFull");
    showToast(t("toast.modeSwitched", { mode: modeLabel }), "success");
  } catch (err) {
    showToast(t("toast.modeSwitchFailed", { err: String(err) }), "error");
  }
}

export async function selectProxyNode(group: string, name: string) {
  try {
    const res = await api.selectProxy(group, name);
    proxiesMap.update((prev) => {
      const target = prev[group];
      if (!target) return prev;
      return { ...prev, [group]: { ...target, now: name } };
    });
    showToast(
      res.appliedLive
        ? t("toast.nodeSelected", { group, name })
        : t("toast.nodeSelectedSaved", { group, name }),
      "success",
    );
  } catch (err) {
    showToast(t("toast.nodeSelectFailed", { err: String(err) }), "error");
  }
}

export async function testSingleNodeDelay(name: string) {
  try {
    const res = await api.testProxyDelay(name);
    const delay = typeof res.delay === "number" ? res.delay : 0;
    delayOverrides.update((m) => ({ ...m, [name]: delay }));
  } catch {
    delayOverrides.update((m) => ({ ...m, [name]: 0 }));
  }
}

export async function testGroupNodesDelay(group: string) {
  busyAction.set(`delay:${group}`);
  try {
    const res = await api.testGroupDelay(group);
    delayOverrides.update((m) => ({ ...m, ...res }));
    await refreshProxies();
    showToast(t("toast.groupDelayDone", { group }), "success");
  } catch (err) {
    showToast(t("toast.delayTestFailed", { err: String(err) }), "error");
  } finally {
    busyAction.set(null);
  }
}

export async function updateAppSettings(patch: Partial<AppSettings>) {
  try {
    if (patch.language) applyLanguage(patch.language);
    if (patch.theme) setColorScheme(patch.theme);
    const updated = await api.updateSettings(patch);
    appSettings.set(updated);
    await refreshStatusAndSettings();
    showToast(t("toast.settingsSaved"), "success");
  } catch (err) {
    showToast(t("toast.settingsSaveFailed", { err: String(err) }), "error");
  }
}

export function buildTerminalProxyCommand(): string {
  const s = appSettings();
  const httpPort = s.httpPort > 0 ? s.httpPort : s.mixedPort || 7890;
  const socksPort = s.socksPort > 0 ? s.socksPort : s.mixedPort || 7890;
  return `export https_proxy=http://127.0.0.1:${httpPort} http_proxy=http://127.0.0.1:${httpPort} all_proxy=socks5://127.0.0.1:${socksPort}`;
}

export async function copyTerminalProxyCommand() {
  const cmd = buildTerminalProxyCommand();
  await Clipboard.writeText(cmd);
  showToast(t("toast.terminalProxyCopied"), "success");
}

export async function flushFakeIpCacheAction() {
  try {
    await api.flushFakeIpCache();
    showToast(t("toast.fakeIpFlushed"), "success");
  } catch (err) {
    showToast(String(err), "error");
  }
}

export async function flushDnsCacheAction() {
  try {
    await api.flushDnsCache();
    showToast(t("toast.dnsCacheFlushed"), "success");
  } catch (err) {
    showToast(String(err), "error");
  }
}

export function traySummaryText(): string {
  const transition = coreTransition();
  if (transition === "starting") return t("status.starting");
  if (transition === "stopping") return t("status.stopping");
  const st = coreStatus();
  if (!st.running) return t("tray.summaryStopped");
  const modeLabel =
    st.mode === "global"
      ? t("mode.global")
      : st.mode === "direct"
        ? t("mode.direct")
        : t("mode.rule");
  return t("tray.summaryRunning", { mode: modeLabel });
}


export const RECOMMENDED_DNS: DnsOverrideConfig = {
  enhancedMode: "fake-ip",
  fakeIpRange: "198.18.0.1/16",
  ipv6: false,
  useHosts: true,
  defaultNameserver: ["223.5.5.5", "119.29.29.29"],
  nameserver: ["https://doh.pub/dns-query", "https://dns.alidns.com/dns-query"],
  fallback: ["https://1.1.1.1/dns-query", "https://dns.google/dns-query"],
  fakeIpFilter: ["*.lan", "*.local", "+.msftconnecttest.com", "localhost.ptlogin2.qq.com"],
};

export function handleToolbarRefresh() {
  void refreshStatusAndSettings();
  if (coreStatus().running) {
    const tab = activeTab();
    if (tab === "proxies") void refreshProxies();
    else if (tab === "connections") void refreshConnections(true);
    else if (tab === "rules") void refreshRules();
    else void refreshTelemetry();
  }
}

export function useAppLifecycle() {
  effect(() => {
    void refreshStatusAndSettings().then(() => {
      if (coreStatus().running) {
        void Promise.all([refreshProxies(), refreshRules(), refreshConnections()]);
      }
    });

    let stopNotifyListener: (() => void) | null = null;
    try {
      stopNotifyListener = Notifications.on("press", () => {
        if (openTrafficNavigator) {
          openTrafficNavigator();
        } else {
          activeTab.set("traffic");
        }
      });
    } catch {
      // ignore if notifications unavailable
    }

    const timer = setInterval(() => {
      void refreshTelemetry();
      const tab = activeTab();
      const needsConns =
        tab === "connections" || (tab === "traffic" && trafficSubTab() === "connections");
      if (coreStatus().running && needsConns) {
        void refreshConnections();
      }
    }, 1500);

    cleanup(() => {
      clearInterval(timer);
      stopNotifyListener?.();
    });
  });

  effect(() => {
    const tab = activeTab();
    const sub = trafficSubTab();
    if (tab === "dashboard") void refreshTrafficAlerts(false);
    if (tab === "proxies") void refreshProxies();
    if (tab === "rules") void refreshRules();
    if (tab === "traffic") void refreshTrafficAlerts(false);
    const needsConns = tab === "connections" || (tab === "traffic" && sub === "connections");
    if (needsConns && coreStatus().running) void refreshConnections();
  });
}
