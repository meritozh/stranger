export type OutboundMode = "rule" | "global" | "direct";
export type FindProcessMode = "strict" | "always" | "off";
export type ProfileFetchMode = "auto" | "direct" | "proxy";
export type LogLevelChoice = "debug" | "info" | "warning" | "error" | "silent";
export type DnsEnhancedMode = "fake-ip" | "redir-host";

export interface GeoxUrlConfig {
  mmdb: string;
  geoip: string;
  geosite: string;
  asn: string;
}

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

export interface TrafficMonitorConfig {
  enabled: boolean;
  proxyOnly: boolean;
  windowSecs: number;
  thresholdMb: number;
  cooldownMins: number;
  notifySystem: boolean;
  ignoredKeys: string[];
}

export interface AppSettings {
  controllerPort: number;
  controllerSecret: string;
  mixedPort: number;
  httpPort: number;
  socksPort: number;
  authentication: string[];
  allowLan: boolean;
  ipv6: boolean;
  unifiedDelay: boolean;
  snifferEnabled: boolean;
  geoAutoUpdate: boolean;
  geoUpdateInterval: number;
  geoxUrl: GeoxUrlConfig;
  findProcessMode: FindProcessMode;
  tunExcludedRoutes: string[];
  autoCloseConnections: boolean;
  startMinimized: boolean;
  closeToTray: boolean;
  trafficMonitor: TrafficMonitorConfig;
  dnsOverrideEnabled: boolean;
  dnsOverride: DnsOverrideConfig;
  outboundMode: OutboundMode;
  logLevel: LogLevelChoice;
  logMaxEntries: number;
  logMaxDiskMb: number;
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
  vpnOnDemand: boolean;
  controllerUrl: string;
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
  updateIntervalHours?: number;
  fetchMode?: ProfileFetchMode;
  userAgent?: string;
  allowInsecure?: boolean;
}

export interface LanSyncSessionInfo {
  active: boolean;
  url: string;
  lanIp: string;
  port: number;
  expiresAt: number;
  servedCount: number;
  qrDataUrl: string;
  profileCount: number;
  overrideCount: number;
  includeSettings: boolean;
}

export interface LanSyncPullResult {
  ok: boolean;
  profilesImported: number;
  overridesImported: number;
  settingsApplied: boolean;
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
  trafficAlertCount?: number;
  latestAlertId?: string | null;
  configFingerprint?: number;
}

export interface CliInstallStatus {
  supported: boolean;
  bundled: boolean;
  installed: boolean;
  needsUpdate: boolean;
  installPath: string | null;
  dirPath: string | null;
  installedVersion: string | null;
  bundledVersion: string;
  pathInEnv: boolean;
  suggestedDir: string;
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
  updatedAtEpoch?: number;
  proxies?: RawProxyNode[];
  subscriptionInfo?: {
    Upload?: number;
    Download?: number;
    Total?: number;
    Expire?: number;
    upload?: number;
    download?: number;
    total?: number;
    expire?: number;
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

export type TrafficFilter = "all" | "streaming" | "proxied" | "match_proxy";

export interface TrafficRankItem {
  name: string;
  upload: number;
  download: number;
  total: number;
  connections: number;
  sharePct: number;
  proxyBytes: number;
  proxyPct: number;
  matchProxyBytes: number;
  serviceName: string | null;
  serviceCategory: string | null;
  serviceRegion: string | null;
  lastRule: string;
  lastPolicy: string;
  suggestedRuleDomain: string | null;
}

export interface TrafficStatsReport {
  rangeDays: 1 | 3 | 7;
  groupBy: "process" | "host" | "service";
  filter: TrafficFilter;
  totalUpload: number;
  totalDownload: number;
  totalBytes: number;
  totalConnections: number;
  proxyBytes: number;
  streamingBytes: number;
  matchProxyBytes: number;
  items: TrafficRankItem[];
}

export type TrafficAlertKind =
  | "domestic_streaming_proxied"
  | "overseas_streaming_match"
  | "match_proxy_high_traffic"
  | "sustained_high_traffic";

export interface TrafficAlertItem {
  id: string;
  entityKey: string;
  kind: TrafficAlertKind;
  severity: "high" | "medium";
  titleTarget: string;
  sampleHost: string;
  sampleProcess: string;
  serviceName: string | null;
  serviceCategory: string | null;
  serviceRegion: string | null;
  suspectedStreaming: boolean;
  rule: string;
  policy: string;
  isProxied: boolean;
  windowSecs: number;
  windowBytes: number;
  proxyBytes: number;
  avgBps: number;
  suggestedRule: string;
  suggestedAction: "DIRECT" | "PROXY" | "REJECT";
  createdAt: number;
  updatedAt: number;
}

export interface TrafficAlertsResponse {
  alerts: TrafficAlertItem[];
  unreadCount: number;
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