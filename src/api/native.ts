import { t } from "nsh/i18n";
import { StrangerCore } from "stranger-native";
import type {
  AppSettings,
  CliInstallStatus,
  ConnectionsResponse,
  CoreStatus,
  DnsQueryResult,
  IpCheckResult,
  LanSyncPullResult,
  LanSyncSessionInfo,
  LogStorageStats,
  MergePreview,
  OutboundMode,
  OverrideMeta,
  ProfileFetchMode,
  ProfileMeta,
  ProxyGroupView,
  ProxyProviderItem,
  RawProxyNode,
  RuleItem,
  RuleProviderItem,
  SiteProbeItem,
  TelemetrySnapshot,
  TrafficAlertItem,
  TrafficAlertsResponse,
  TrafficFilter,
  TrafficStatsReport,
} from "../types";

export async function nativeCall<T>(route: string, body: Record<string, unknown> = {}): Promise<T> {
  const raw = await StrangerCore.request(route, JSON.stringify(body));
  return JSON.parse(raw) as T;
}

export const api = {
  status: () => nativeCall<CoreStatus>("/status"),
  startCore: () => nativeCall<CoreStatus>("/core/start"),
  stopCore: () => nativeCall<CoreStatus>("/core/stop"),
  reloadCore: () => nativeCall<CoreStatus>("/core/reload"),
  updateGeoDatabases: () => nativeCall<{ ok: boolean }>("/geo/update"),
  setMode: (mode: OutboundMode) => nativeCall<CoreStatus>("/core/mode", { mode }),

  getSettings: () => nativeCall<AppSettings>("/settings/get"),
  updateSettings: (patch: Partial<AppSettings>) =>
    nativeCall<AppSettings>("/settings/update", patch as Record<string, unknown>),

  telemetrySnapshot: () => nativeCall<TelemetrySnapshot>("/telemetry/snapshot"),
  clearLogs: () => nativeCall<{ ok: boolean }>("/logs/clear"),
  logStats: () => nativeCall<LogStorageStats>("/logs/stats"),
  trafficStats: (params: {
    rangeDays: 1 | 3 | 7;
    groupBy: "process" | "host" | "service";
    filter?: TrafficFilter;
    sortBy: "total" | "download" | "upload" | "proxy" | "connections" | "name";
    descending: boolean;
    query?: string;
  }) => nativeCall<TrafficStatsReport>("/stats/traffic", params as Record<string, unknown>),
  clearTrafficStats: () => nativeCall<{ ok: boolean }>("/stats/clear"),
  listTrafficAlerts: () => nativeCall<TrafficAlertsResponse>("/traffic/alerts"),
  dismissTrafficAlert: (params: { id?: string; all?: boolean }) =>
    nativeCall<TrafficAlertsResponse>("/traffic/alerts/dismiss", params as Record<string, unknown>),
  ignoreTrafficAlertKey: (key: string) =>
    nativeCall<{
      ok: boolean;
      settings: AppSettings;
      alerts: TrafficAlertItem[];
      unreadCount: number;
    }>("/traffic/alerts/ignore", { key }),
  unignoreTrafficAlertKey: (key: string) =>
    nativeCall<{ ok: boolean; settings: AppSettings }>("/traffic/alerts/unignore", { key }),
  applyTrafficRule: (rule: string, alertId?: string) =>
    nativeCall<{
      ok: boolean;
      rule: string;
      override: OverrideMeta;
      overrides: OverrideMeta[];
      alerts: TrafficAlertItem[];
      unreadCount: number;
    }>("/traffic/rules/apply", { rule, ...(alertId ? { alertId } : {}) }),

  listProxies: () =>
    nativeCall<{
      source?: "live" | "config";
      proxies: Record<string, RawProxyNode>;
      providers: Record<string, ProxyProviderItem>;
    }>("/proxies/list"),
  selectProxy: (group: string, name: string) =>
    nativeCall<{ ok: boolean; appliedLive?: boolean; closedConnections?: number }>(
      "/proxies/select",
      { group, name },
    ),
  flushFakeIpCache: () => nativeCall<{ ok: boolean }>("/cache/flush-fakeip"),
  flushDnsCache: () => nativeCall<{ ok: boolean }>("/cache/flush-dns"),
  testProxyDelay: (name: string, timeout = 5000) =>
    nativeCall<{ delay?: number; message?: string }>("/proxies/delay", { name, timeout }),
  testGroupDelay: (group: string, timeout = 5000) =>
    nativeCall<Record<string, number>>("/proxies/group-delay", { group, timeout }),
  updateProxyProvider: (name: string) =>
    nativeCall<{ ok: boolean }>("/providers/proxies/update", { name }),

  listConnections: () => nativeCall<ConnectionsResponse>("/connections/list"),
  closeConnection: (id: string) => nativeCall<{ ok: boolean }>("/connections/close", { id }),
  closeAllConnections: () => nativeCall<{ ok: boolean }>("/connections/close-all"),
  clearClosedConnections: () => nativeCall<{ ok: boolean }>("/connections/clear-closed"),

  listRules: () =>
    nativeCall<{
      source?: "live" | "config";
      rules: RuleItem[];
      providers: Record<string, RuleProviderItem>;
    }>("/rules/list"),
  updateRuleProvider: (name: string) =>
    nativeCall<{ ok: boolean }>("/providers/rules/update", { name }),

  listProfiles: () =>
    nativeCall<{ profiles: ProfileMeta[]; activeProfileId: string | null }>("/profiles/list"),
  activateProfile: (id: string) =>
    nativeCall<{ activeProfileId: string | null; profiles: ProfileMeta[] }>("/profiles/activate", {
      id,
    }),
  importProfileUrl: (params: {
    url: string;
    name?: string;
    updateIntervalHours?: number;
    fetchMode?: ProfileFetchMode;
    userAgent?: string;
    allowInsecure?: boolean;
  }) =>
    nativeCall<{ profiles: ProfileMeta[]; activeProfileId: string | null }>(
      "/profiles/import-url",
      params as Record<string, unknown>,
    ),
  importProfileLocal: (name: string, content: string) =>
    nativeCall<{ profiles: ProfileMeta[]; activeProfileId: string | null }>(
      "/profiles/import-local",
      { name, content },
    ),
  updateProfileOptions: (params: {
    id: string;
    name?: string;
    url?: string;
    updateIntervalHours?: number;
    fetchMode?: ProfileFetchMode;
    userAgent?: string;
    allowInsecure?: boolean;
  }) =>
    nativeCall<{ ok: boolean; profiles: ProfileMeta[] }>(
      "/profiles/update-options",
      params as Record<string, unknown>,
    ),
  updateProfile: (id: string) =>
    nativeCall<{ profiles: ProfileMeta[] }>("/profiles/update", { id }),
  updateAllProfiles: () =>
    nativeCall<{
      ok: boolean;
      updatedCount: number;
      failedCount: number;
      failedNames: string[];
      profiles: ProfileMeta[];
    }>("/profiles/update-all"),
  getProfileContent: (id: string) =>
    nativeCall<{ id: string; content: string }>("/profiles/get-content", { id }),
  saveProfileContent: (id: string, content: string) =>
    nativeCall<{ ok: boolean; profiles: ProfileMeta[] }>("/profiles/save-content", { id, content }),
  deleteProfile: (id: string) =>
    nativeCall<{ profiles: ProfileMeta[]; activeProfileId: string | null }>("/profiles/delete", {
      id,
    }),
  previewMergedConfig: () => nativeCall<MergePreview>("/profiles/preview-merged"),

  listOverrides: () => nativeCall<{ overrides: OverrideMeta[] }>("/overrides/list"),
  createOverride: (name: string, description: string, content: string) =>
    nativeCall<{ override: OverrideMeta; overrides: OverrideMeta[] }>("/overrides/create", {
      name,
      description,
      content,
    }),
  toggleOverride: (id: string, enabled: boolean) =>
    nativeCall<{ overrides: OverrideMeta[] }>("/overrides/toggle", { id, enabled }),
  moveOverride: (id: string, direction: "up" | "down") =>
    nativeCall<{ overrides: OverrideMeta[] }>("/overrides/move", { id, direction }),
  getOverrideContent: (id: string) =>
    nativeCall<{ id: string; content: string }>("/overrides/get-content", { id }),
  saveOverrideContent: (id: string, content: string, name?: string, description?: string) =>
    nativeCall<{ ok: boolean; overrides: OverrideMeta[] }>("/overrides/save-content", {
      id,
      content,
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
    }),
  deleteOverride: (id: string) =>
    nativeCall<{ overrides: OverrideMeta[] }>("/overrides/delete", { id }),

  checkIp: () => nativeCall<IpCheckResult>("/toolbox/ip"),
  dnsQuery: (domain: string, type: string) =>
    nativeCall<DnsQueryResult>("/toolbox/dns", { domain, type }),
  probeSites: (useProxy = true) =>
    nativeCall<{ items: SiteProbeItem[] }>("/toolbox/probe", { useProxy }),

  startLanSync: (params: {
    includeProfiles: boolean;
    includeOverrides: boolean;
    includeSettings: boolean;
  }) => nativeCall<LanSyncSessionInfo>("/sync/lan/start", params as Record<string, unknown>),
  lanSyncStatus: () => nativeCall<LanSyncSessionInfo>("/sync/lan/status"),
  stopLanSync: () => nativeCall<LanSyncSessionInfo>("/sync/lan/stop"),
  pullLanSync: (url: string) => nativeCall<LanSyncPullResult>("/sync/lan/pull", { url }),
  scanLanSyncQr: () => nativeCall<LanSyncPullResult>("/sync/lan/scan"),

  openSystemDir: (kind: "config" | "logs") =>
    nativeCall<{ ok: boolean; path: string }>("/system/open-dir", { kind }),
  diagnosticReport: () => nativeCall<{ ok: boolean; report: string }>("/system/diagnostic-report"),

  cliStatus: () => nativeCall<CliInstallStatus>("/cli/status"),
  installCli: () => nativeCall<CliInstallStatus>("/cli/install"),
  uninstallCli: () => nativeCall<CliInstallStatus>("/cli/uninstall"),
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatTimeAgo(epochSecs: number): string {
  if (!epochSecs) return t("common.neverUpdated");
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - epochSecs);
  if (diff < 60) return t("common.justNow");
  if (diff < 3600) return t("common.minutesAgo", { n: Math.floor(diff / 60) });
  if (diff < 86400) return t("common.hoursAgo", { n: Math.floor(diff / 3600) });
  return t("common.daysAgo", { n: Math.floor(diff / 86400) });
}

export function formatVpnStatus(status: string): string {
  switch (status) {
    case "connected":
    case "running":
      return t("status.connected");
    case "connecting":
      return t("status.connecting");
    case "reasserting":
      return t("status.reasserting");
    case "disconnecting":
      return t("status.disconnecting");
    case "disconnected":
    case "stopped":
      return t("status.disconnected");
    case "unconfigured":
      return t("status.unconfigured");
    default:
      return status || t("status.unknown");
  }
}

export function formatExpireDate(epochSecs: number): string {
  if (!epochSecs) return t("common.noExpiry");
  const d = new Date(epochSecs * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getLatestDelay(node: RawProxyNode | undefined): number | null {
  if (!node || !node.history || node.history.length === 0) return null;
  const last = node.history[node.history.length - 1];
  return typeof last?.delay === "number" ? last.delay : null;
}

export function latencyTone(ms: number | null): "fast" | "medium" | "slow" | "timeout" | "none" {
  if (ms == null) return "none";
  if (ms <= 0) return "timeout";
  if (ms < 180) return "fast";
  if (ms < 450) return "medium";
  return "slow";
}

const GROUP_TYPES = new Set([
  "Selector",
  "URLTest",
  "Fallback",
  "LoadBalance",
  "Relay",
  "Smart",
]);

export function extractProxyGroups(
  proxies: Record<string, RawProxyNode>,
  mode: OutboundMode,
): ProxyGroupView[] {
  const global = proxies["GLOBAL"];
  const orderedNames =
    global && Array.isArray(global.all)
      ? global.all.filter((name) => {
          const item = proxies[name];
          return item && GROUP_TYPES.has(item.type);
        })
      : Object.keys(proxies).filter((name) => {
          if (name === "GLOBAL") return false;
          const item = proxies[name];
          return item && GROUP_TYPES.has(item.type);
        });

  const groups: ProxyGroupView[] = [];
  if (mode === "global" && global && Array.isArray(global.all)) {
    groups.push({
      name: "GLOBAL",
      type: global.type,
      now: global.now ?? "",
      all: global.all,
      selectable: true,
    });
  }

  for (const name of orderedNames) {
    const item = proxies[name];
    if (!item || !Array.isArray(item.all)) continue;
    groups.push({
      name,
      type: item.type,
      now: item.now ?? "",
      all: item.all,
      selectable: item.type === "Selector",
    });
  }
  return groups;
}