import { t } from "nsh/i18n";
import { StrangerCore } from "stranger-native";
import type {
  AppSettings,
  ConnectionsResponse,
  CoreStatus,
  CustomBaseMeta,
  CustomNodeMeta,
  CustomProxyGroup,
  CustomProxyProvider,
  CustomRule,
  CustomRuleProvider,
  CustomRuleType,
  DnsQueryResult,
  IpCheckResult,
  LogStorageStats,
  MergePlan,
  MergePlanState,
  MergePreview,
  OutboundMode,
  OverrideMeta,
  ProfileMeta,
  ProxyGroupView,
  ProxyProviderItem,
  RawProxyNode,
  RuleItem,
  RuleProviderBehavior,
  RuleProviderFormat,
  RuleProviderItem,
  RuleProviderType,
  SiteProbeItem,
  TelemetrySnapshot,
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
  setMode: (mode: OutboundMode) => nativeCall<CoreStatus>("/core/mode", { mode }),

  getSettings: () => nativeCall<AppSettings>("/settings/get"),
  updateSettings: (patch: Partial<AppSettings>) =>
    nativeCall<AppSettings>("/settings/update", patch as Record<string, unknown>),

  telemetrySnapshot: () => nativeCall<TelemetrySnapshot>("/telemetry/snapshot"),
  clearLogs: () => nativeCall<{ ok: boolean }>("/logs/clear"),
  logStats: () => nativeCall<LogStorageStats>("/logs/stats"),
  trafficStats: (params: {
    rangeDays: 1 | 3 | 7;
    groupBy: "process" | "host";
    sortBy: "total" | "download" | "upload" | "connections" | "name";
    descending: boolean;
    query?: string;
  }) => nativeCall<TrafficStatsReport>("/stats/traffic", params as Record<string, unknown>),
  clearTrafficStats: () => nativeCall<{ ok: boolean }>("/stats/clear"),

  listProxies: () =>
    nativeCall<{
      source?: "live" | "config";
      proxies: Record<string, RawProxyNode>;
      providers: Record<string, ProxyProviderItem>;
    }>("/proxies/list"),
  selectProxy: (group: string, name: string) =>
    nativeCall<{ ok: boolean; appliedLive?: boolean }>("/proxies/select", { group, name }),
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

  listProfiles: () => nativeCall<{ profiles: ProfileMeta[] }>("/profiles/list"),
  importProfileUrl: (url: string, name?: string) =>
    nativeCall<{ profiles: ProfileMeta[] }>("/profiles/import-url", { url, name }),
  importProfileLocal: (name: string, content: string) =>
    nativeCall<{ profiles: ProfileMeta[] }>("/profiles/import-local", { name, content }),
  updateProfile: (id: string) =>
    nativeCall<{ profiles: ProfileMeta[] }>("/profiles/update", { id }),
  getProfileContent: (id: string) =>
    nativeCall<{ id: string; content: string }>("/profiles/get-content", { id }),
  saveProfileContent: (id: string, content: string) =>
    nativeCall<{ ok: boolean; profiles: ProfileMeta[] }>("/profiles/save-content", { id, content }),
  deleteProfile: (id: string) =>
    nativeCall<{ profiles: ProfileMeta[] }>("/profiles/delete", { id }),
  listCustomBases: () => nativeCall<{ bases: CustomBaseMeta[] }>("/custom-bases/list"),
  createCustomBase: (name: string, description: string, content: string) =>
    nativeCall<{ base: CustomBaseMeta; bases: CustomBaseMeta[] }>("/custom-bases/create", {
      name,
      description,
      content,
    }),
  getCustomBaseContent: (id: string) =>
    nativeCall<{ id: string; content: string }>("/custom-bases/get-content", { id }),
  saveCustomBaseContent: (id: string, content: string) =>
    nativeCall<{ ok: boolean; bases: CustomBaseMeta[] }>("/custom-bases/save-content", {
      id,
      content,
    }),
  deleteCustomBase: (id: string) =>
    nativeCall<{ bases: CustomBaseMeta[] }>("/custom-bases/delete", { id }),
  previewMergedConfig: () => nativeCall<MergePreview>("/profiles/preview-merged"),
  getMergePlan: () => nativeCall<MergePlanState>("/merge-plan/get"),
  saveMergePlan: (plan: MergePlan) =>
    nativeCall<MergePlanState>("/merge-plan/save", plan as unknown as Record<string, unknown>),
  resetMergePlan: () => nativeCall<MergePlanState>("/merge-plan/reset"),

  listCustomProviders: () =>
    nativeCall<{ providers: CustomProxyProvider[] }>("/custom-providers/list"),
  saveCustomProvider: (provider: CustomProxyProvider) =>
    nativeCall<{
      provider: CustomProxyProvider;
      providers: CustomProxyProvider[];
    }>("/custom-providers/save", provider as unknown as Record<string, unknown>),
  toggleCustomProvider: (id: string, enabled: boolean) =>
    nativeCall<{ providers: CustomProxyProvider[] }>(
      "/custom-providers/toggle",
      { id, enabled },
    ),
  deleteCustomProvider: (id: string) =>
    nativeCall<{ providers: CustomProxyProvider[] }>(
      "/custom-providers/delete",
      { id },
    ),

  listCustomGroups: () => nativeCall<{ groups: CustomProxyGroup[] }>("/custom-groups/list"),
  saveCustomGroup: (group: CustomProxyGroup) =>
    nativeCall<{ group: CustomProxyGroup; groups: CustomProxyGroup[] }>(
      "/custom-groups/save",
      group as unknown as Record<string, unknown>,
    ),
  toggleCustomGroup: (id: string, enabled: boolean) =>
    nativeCall<{ groups: CustomProxyGroup[] }>("/custom-groups/toggle", { id, enabled }),
  moveCustomGroup: (id: string, direction: "up" | "down") =>
    nativeCall<{ groups: CustomProxyGroup[] }>("/custom-groups/move", { id, direction }),
  deleteCustomGroup: (id: string) =>
    nativeCall<{ groups: CustomProxyGroup[] }>("/custom-groups/delete", { id }),

  listCustomNodes: () => nativeCall<{ nodes: CustomNodeMeta[] }>("/custom-nodes/list"),
  importCustomNodeUri: (uri: string) =>
    nativeCall<{ added: number; nodes: CustomNodeMeta[] }>("/custom-nodes/import-uri", { uri }),
  toggleCustomNode: (id: string, enabled: boolean) =>
    nativeCall<{ nodes: CustomNodeMeta[] }>("/custom-nodes/toggle", { id, enabled }),
  deleteCustomNode: (id: string) =>
    nativeCall<{ nodes: CustomNodeMeta[] }>("/custom-nodes/delete", { id }),

  listCustomRules: () => nativeCall<{ rules: CustomRule[] }>("/custom-rules/list"),
  createCustomRule: (params: {
    id?: string;
    ruleType: string;
    payload: string;
    target: string;
    noResolve?: boolean;
    note?: string;
  }) =>
    nativeCall<{ rule: CustomRule; rules: CustomRule[] }>("/custom-rules/save", params),
  importCustomRulesYaml: (yaml: string, mode: "append" | "replace" = "append") =>
    nativeCall<{ rules: CustomRule[]; added: number }>("/custom-rules/import-yaml", {
      yaml,
      mode,
    }),
  toggleCustomRule: (id: string, enabled: boolean) =>
    nativeCall<{ rules: CustomRule[] }>("/custom-rules/toggle", { id, enabled }),
  moveCustomRule: (id: string, direction: "up" | "down") =>
    nativeCall<{ rules: CustomRule[] }>("/custom-rules/move", { id, direction }),
  deleteCustomRule: (id: string) =>
    nativeCall<{ rules: CustomRule[] }>("/custom-rules/delete", { id }),

  listCustomRuleProviders: () =>
    nativeCall<{ providers: CustomRuleProvider[] }>("/custom-rule-providers/list"),
  saveCustomRuleProvider: (params: {
    id?: string;
    name: string;
    providerType: RuleProviderType;
    url: string;
    path: string;
    behavior: RuleProviderBehavior;
    format: RuleProviderFormat;
    interval: number;
    enabled?: boolean;
  }) =>
    nativeCall<{ provider: CustomRuleProvider; providers: CustomRuleProvider[] }>(
      "/custom-rule-providers/save",
      params,
    ),
  importCustomRuleProvidersYaml: (yaml: string, mode: "merge" | "replace" = "merge") =>
    nativeCall<{ providers: CustomRuleProvider[]; added: number; updated: number }>(
      "/custom-rule-providers/import-yaml",
      { yaml, mode },
    ),
  toggleCustomRuleProvider: (id: string, enabled: boolean) =>
    nativeCall<{ providers: CustomRuleProvider[] }>("/custom-rule-providers/toggle", {
      id,
      enabled,
    }),
  deleteCustomRuleProvider: (id: string) =>
    nativeCall<{ providers: CustomRuleProvider[] }>("/custom-rule-providers/delete", { id }),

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
  saveOverrideContent: (id: string, content: string) =>
    nativeCall<{ ok: boolean; overrides: OverrideMeta[] }>("/overrides/save-content", {
      id,
      content,
    }),
  deleteOverride: (id: string) =>
    nativeCall<{ overrides: OverrideMeta[] }>("/overrides/delete", { id }),

  checkIp: () => nativeCall<IpCheckResult>("/toolbox/ip"),
  dnsQuery: (domain: string, type: string) =>
    nativeCall<DnsQueryResult>("/toolbox/dns", { domain, type }),
  probeSites: (useProxy = true) =>
    nativeCall<{ items: SiteProbeItem[] }>("/toolbox/probe", { useProxy }),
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