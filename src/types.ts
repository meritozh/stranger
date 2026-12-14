export type OutboundMode = "rule" | "global" | "direct";
export type ControllerMode = "local" | "remote";
export type TunStack = "gvisor" | "mixed" | "system";
export type LogLevelChoice = "debug" | "info" | "warning" | "error" | "silent";
export type DnsEnhancedMode = "fake-ip" | "redir-host";

export interface DnsOverrideConfig {
  enhancedMode: DnsEnhancedMode;
  fakeIpRange: string;
  ipv6: boolean;
  useHosts: boolean;
  defaultNameserver: string[];
  nameserver: string[];
  fallback: string[];
  fakeIpFilter: string[];
}
export type ThemeChoice = "system" | "light" | "dark";
export type LanguageChoice = "system" | "zh" | "en";

export type TabId =
  | "dashboard"
  | "proxies"
  | "profiles"
  | "connections"
  | "traffic"
  | "logs"
  | "rules"
  | "toolbox"
  | "settings";

export interface AppSettings {
  controllerMode: ControllerMode;
  controllerHost: string;
  controllerPort: number;
  controllerSecret: string;
  mixedPort: number;
  allowLan: boolean;
  ipv6: boolean;
  unifiedDelay: boolean;
  dnsOverrideEnabled: boolean;
  dnsOverride: DnsOverrideConfig;
  outboundMode: OutboundMode;
  logLevel: LogLevelChoice;
  logMaxEntries: number;
  logMaxDiskMb: number;
  tunEnabled: boolean;
  tunStack: TunStack;
  vpnOnDemand: boolean;
  theme: ThemeChoice;
  language: LanguageChoice;
  coreRepo: string;
  latencyTestUrl: string;
}

export interface CoreStatus {
  running: boolean;
  controllerReachable: boolean;
  coreVersion: string | null;
  platform: "macos" | "ios" | "other";
  tunEnabled: boolean;
  vpnOnDemand: boolean;
  controllerUrl: string;
  controllerMode: ControllerMode;
  mode: OutboundMode;
  vpnStatus: string;
  dataDir: string;
  lastError: string | null;
}

export interface SubscriptionInfo {
  upload: number;
  download: number;
  total: number;
  expire: number;
}

export interface ProfileMeta {
  id: string;
  name: string;
  kind: "remote" | "local";
  url: string | null;
  updatedAt: number;
  subscriptionInfo: SubscriptionInfo | null;
  nodeCount: number;
  groupCount: number;
  ruleProviderCount?: number;
  ruleCount: number;
}

export interface CustomBaseMeta {
  id: string;
  name: string;
  description: string;
  updatedAt: number;
}

export interface CustomNodeMeta {
  id: string;
  name: string;
  proxyType: string;
  server: string;
  port: number;
  enabled: boolean;
  createdAt: number;
}

export type CustomRuleType =
  | "RULE-SET"
  | "DOMAIN-SUFFIX"
  | "DOMAIN"
  | "DOMAIN-KEYWORD"
  | "PROCESS-NAME"
  | "IP-CIDR"
  | "IP-CIDR6"
  | "GEOIP"
  | "GEOSITE"
  | "MATCH";

export type CustomGroupType = "select" | "url-test" | "fallback" | "load-balance";
export type CustomGroupMemberMode =
  | "include_all_proxies"
  | "include_all"
  | "providers"
  | "manual";

export interface CustomProxyGroup {
  id: string;
  name: string;
  enabled: boolean;
  order: number;
  groupType: CustomGroupType;
  memberMode: CustomGroupMemberMode;
  proxies: string[];
  useProviders: string[];
  filter: string;
  excludeFilter: string;
  testUrl: string;
  interval: number;
  tolerance?: number | null;
  updatedAt: number;
}

export interface CustomRule {
  id: string;
  enabled: boolean;
  order: number;
  ruleType: string;
  payload: string;
  target: string;
  noResolve?: boolean | null;
  note: string;
  updatedAt: number;
}

export type RuleProviderType = "http" | "file";
export type RuleProviderBehavior = "domain" | "ipcidr" | "classical";
export type RuleProviderFormat = "yaml" | "text" | "mrs";

export interface CustomRuleProvider {
  id: string;
  name: string;
  providerType: RuleProviderType;
  url: string;
  path: string;
  behavior: RuleProviderBehavior;
  format: RuleProviderFormat;
  interval: number;
  enabled: boolean;
  createdAt: number;
}

export interface QuickRuleDraft {
  id?: string;
  mode?: "form" | "yaml";
  ruleType: string;
  payload: string;
  target?: string;
  noResolve?: boolean;
  note?: string;
}

export interface MergePlan {
  generalSource: string | null;
  proxiesSources: string[] | null;
  groupsSources: string[] | null;
  ruleProvidersSources: string[] | null;
  rulesSources: string[] | null;
  applyOverrides: boolean;
}

export interface ResolvedMergePlan {
  generalSource: string | null;
  proxiesSources: string[];
  groupsSources: string[];
  ruleProvidersSources: string[];
  rulesSources: string[];
  applyOverrides: boolean;
  isCustom: boolean;
}

export type CustomProviderSourceKind = "http" | "profile" | "custom_nodes";

export interface CustomProxyProvider {
  id: string;
  name: string;
  enabled: boolean;
  sourceKind: CustomProviderSourceKind;
  url: string;
  interval: number;
  proxy: string;
  profileId: string | null;
  customNodeIds: string[];
  dialerProxy: string;
  additionalPrefix: string;
  updatedAt: number;
}

export interface MergePlanState {
  plan: MergePlan;
  resolved: ResolvedMergePlan;
  summary: {
    nodeCount: number;
    groupCount: number;
    ruleProviderCount?: number;
    ruleCount: number;
    appliedOverrides: string[];
  };
}

export interface OverrideMeta {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  order: number;
  updatedAt: number;
}

export interface TrafficPoint {
  ts: number;
  up: number;
  down: number;
}

export interface LogEntry {
  id: number;
  ts: number;
  level: string;
  payload: string;
}

export interface TelemetrySnapshot {
  up: number;
  down: number;
  upTotal: number;
  downTotal: number;
  memory: number;
  activeConnections: number;
  history: TrafficPoint[];
  logs: LogEntry[];
}

export interface MergePreview {
  yaml: string;
  nodeCount: number;
  groupCount: number;
  ruleProviderCount?: number;
  ruleCount: number;
  appliedOverrides: string[];
}

export interface ProxyHistoryItem {
  time: string;
  delay: number;
}

export interface RawProxyNode {
  name: string;
  type: string;
  now?: string;
  all?: string[];
  server?: string;
  port?: number;
  udp?: boolean;
  dialerProxy?: string;
  history?: ProxyHistoryItem[];
}

export interface ProxyProviderItem {
  name: string;
  vehicleType?: string;
  updatedAt?: string;
  proxies?: RawProxyNode[];
  subscriptionInfo?: {
    Upload?: number;
    Download?: number;
    Total?: number;
    Expire?: number;
  };
}

export interface ProxyGroupView {
  name: string;
  type: string;
  now: string;
  all: string[];
  selectable: boolean;
}

export interface ConnectionMetadata {
  network: string;
  type: string;
  sourceIP: string;
  destinationIP: string;
  sourcePort: string;
  destinationPort: string;
  host: string;
  process?: string;
  processPath?: string;
  dnsMode?: string;
}

export interface ConnectionItem {
  seq: number;
  id: string;
  status: "active" | "closed";
  metadata: ConnectionMetadata;
  upload: number;
  download: number;
  uploadSpeed: number;
  downloadSpeed: number;
  maxUploadSpeed: number;
  maxDownloadSpeed: number;
  start: string;
  closedAt?: number | null;
  chains: string[];
  rule: string;
  rulePayload: string;
}

export interface ConnectionsResponse {
  downloadTotal: number;
  uploadTotal: number;
  activeCount?: number;
  closedCount?: number;
  memory?: number;
  connections: ConnectionItem[] | null;
}

export interface RuleItem {
  type: string;
  payload: string;
  proxy: string;
  size?: number;
}

export interface RuleProviderItem {
  name: string;
  behavior?: string;
  ruleCount?: number;
  vehicleType?: string;
  updatedAt?: string;
}

export interface IpEndpointInfo {
  ip: string;
  country: string;
  city: string;
  isp: string;
  latencyMs: number;
  error: string | null;
}

export interface IpCheckResult {
  direct: IpEndpointInfo;
  proxied: IpEndpointInfo;
}

export interface DnsQueryResult {
  domain: string;
  type: string;
  latencyMs: number;
  response: {
    Status?: number;
    Answer?: Array<{
      name?: string;
      type?: number;
      TTL?: number;
      data?: string;
    }>;
  };
}

export interface LogStorageStats {
  memoryCount: number;
  maxEntries: number;
  diskBytes: number;
  maxDiskBytes: number;
}

export interface TrafficRankItem {
  name: string;
  upload: number;
  download: number;
  total: number;
  connections: number;
  sharePct: number;
}

export interface TrafficStatsReport {
  rangeDays: 1 | 3 | 7;
  groupBy: "process" | "host";
  totalUpload: number;
  totalDownload: number;
  totalBytes: number;
  totalConnections: number;
  items: TrafficRankItem[];
}

export interface SiteProbeItem {
  name: string;
  url: string;
  category: string;
  ok: boolean;
  status: number;
  latencyMs: number;
  error: string | null;
}