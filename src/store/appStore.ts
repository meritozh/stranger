import { batch, cleanup, effect, platform, setColorScheme, signal } from "nsh";
import { setLocale, t } from "nsh/i18n";
import { api } from "../api/native";
import type {
  AppSettings,
  ConnectionItem,
  CoreStatus,
  CustomBaseMeta,
  CustomNodeMeta,
  CustomProxyGroup,
  CustomProxyProvider,
  CustomRule,
  CustomRuleProvider,
  DnsOverrideConfig,
  MergePlanState,
  QuickRuleDraft,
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
  tunEnabled: true,
  vpnOnDemand: false,
  controllerUrl: "http://127.0.0.1:9090",
  controllerMode: "local",
  mode: "rule",
  vpnStatus: "disconnected",
  dataDir: "",
  lastError: null,
};

const DEFAULT_SETTINGS: AppSettings = {
  controllerMode: "local",
  controllerHost: "127.0.0.1",
  controllerPort: 9090,
  controllerSecret: "",
  mixedPort: 7890,
  allowLan: false,
  ipv6: true,
  unifiedDelay: true,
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
  tunEnabled: true,
  tunStack: "gvisor",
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
};

/**
 * iOS NEPacketTunnelProvider runs inside a strict app sandbox and cannot inspect
 * other apps' process names; automatically disable By-Process / PROCESS-NAME UI on iOS.
 */
export const isIOS = platform.os === "ios";
export const supportsProcessRouting = platform.os !== "ios";

const PROCESS_RULE_TYPES = new Set([
  "PROCESS-NAME",
  "PROCESS-PATH",
  "PROCESS-NAME-REGEX",
  "PROCESS-PATH-REGEX",
  "PROCESS-NAME-WILDCARD",
  "PROCESS-PATH-WILDCARD",
  "UID",
]);

export function isProcessRuleType(ruleType: string): boolean {
  return PROCESS_RULE_TYPES.has(ruleType.trim().toUpperCase());
}

export const activeTab = signal<TabId>("dashboard");
export const coreStatus = signal<CoreStatus>(DEFAULT_STATUS, {
  equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
});
export const appSettings = signal<AppSettings>(DEFAULT_SETTINGS);
export const telemetry = signal<TelemetrySnapshot>(DEFAULT_TELEMETRY);

export const profiles = signal<ProfileMeta[]>([]);
export const customBases = signal<CustomBaseMeta[]>([]);
export const overrides = signal<OverrideMeta[]>([]);
export const customNodes = signal<CustomNodeMeta[]>([]);
export const customProviders = signal<CustomProxyProvider[]>([]);
export const customGroups = signal<CustomProxyGroup[]>([]);
export const customRules = signal<CustomRule[]>([]);
export const customRuleProviders = signal<CustomRuleProvider[]>([]);
export const mergePlanState = signal<MergePlanState | null>(null);
export const quickRuleDraft = signal<QuickRuleDraft | null>(null);

export async function refreshMergePlan() {
  try {
    const res = await api.getMergePlan();
    mergePlanState.set(res);
  } catch {
    // Ignore if no profiles exist yet
  }
}

export async function refreshCustomGroups() {
  try {
    const res = await api.listCustomGroups();
    customGroups.set(res.groups);
  } catch {
    // Ignore transient failures
  }
}

export async function refreshCustomProviders() {
  try {
    const res = await api.listCustomProviders();
    customProviders.set(res.providers);
  } catch {
    // Ignore transient failures
  }
}

export async function refreshCustomRuleProviders() {
  try {
    const res = await api.listCustomRuleProviders();
    customRuleProviders.set(res.providers);
  } catch {
    // Ignore transient failures
  }
}

export function openQuickRuleModal(draft: QuickRuleDraft) {
  if (!supportsProcessRouting && isProcessRuleType(draft.ruleType)) {
    quickRuleDraft.set({ ...draft, ruleType: "DOMAIN-SUFFIX" });
    return;
  }
  quickRuleDraft.set(draft);
}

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

export const busyAction = signal<string | null>(null);
export const toastNotice = signal<ToastNotice | null>(null);

let toastSeq = 1;
let toastTimer: number | undefined;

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
    const [cfg, profRes, basesRes, ovrRes, nodesRes, cpRes, cgRes, crRes, crpRes, mpRes] =
      await Promise.all([
        api.getSettings(),
        api.listProfiles(),
        api.listCustomBases().catch(() => null),
        api.listOverrides(),
        api.listCustomNodes(),
        api.listCustomProviders().catch(() => null),
        api.listCustomGroups().catch(() => null),
        api.listCustomRules(),
        api.listCustomRuleProviders().catch(() => null),
        api.getMergePlan().catch(() => null),
      ]);
    batch(() => {
      appSettings.set(cfg);
      profiles.set(profRes.profiles);
      if (basesRes) customBases.set(basesRes.bases);
      overrides.set(ovrRes.overrides);
      customNodes.set(nodesRes.nodes);
      if (cpRes) customProviders.set(cpRes.providers);
      if (cgRes) customGroups.set(cgRes.groups);
      customRules.set(crRes.rules);
      if (crpRes) customRuleProviders.set(crpRes.providers);
      if (mpRes) mergePlanState.set(mpRes);
    });
    setColorScheme(cfg.theme);
    applyLanguage(cfg.language ?? "system");
    const st = await api.status();
    coreStatus.set(st);
    await Promise.all([refreshProxies(), refreshRules()]);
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

export async function refreshTelemetry() {
  try {
    const [snap, st] = await Promise.all([api.telemetrySnapshot(), api.status()]);
    batch(() => {
      telemetry.set(snap);
      coreStatus.set(st);
    });
  } catch {
    // ignore transient poll failures
  }
}

export async function toggleCoreRunning() {
  if (busyAction()) return;
  const currentlyRunning = coreStatus().running;
  busyAction.set(currentlyRunning ? "stop" : "start");
  try {
    const st = currentlyRunning ? await api.stopCore() : await api.startCore();
    coreStatus.set(st);
    if (st.running) {
      showToast(t("toast.coreStarted"), "success");
      await Promise.all([refreshProxies(), refreshRules(), refreshTelemetry()]);
    } else {
      showToast(t("toast.coreStopped"), "info");
      connections.set([]);
      await Promise.all([refreshProxies(), refreshRules()]);
    }
  } catch (err) {
    showToast(String(err), "error");
  } finally {
    busyAction.set(null);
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

export function traySummaryText(): string {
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

    const timer = setInterval(() => {
      void refreshTelemetry();
      const tab = activeTab();
      if (coreStatus().running && tab === "connections") {
        void refreshConnections();
      }
    }, 1500);

    cleanup(() => clearInterval(timer));
  });

  effect(() => {
    const tab = activeTab();
    if (tab === "proxies") void refreshProxies();
    if (tab === "rules") void refreshRules();
    if (tab === "connections" && coreStatus().running) void refreshConnections();
  });
}
