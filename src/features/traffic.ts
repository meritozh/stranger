import { Clipboard, computed, effect, signal } from "nsh";
import type { DataTableColumn, DataTableSort } from "nsh/base";
import { t } from "nsh/i18n";
import { api, formatBytes } from "../api/native";
import {
  applyTrafficRule,
  refreshTrafficAlerts,
  showToast,
  supportsProcessRouting,
  trafficAlerts,
} from "../store/appStore";
import type { TrafficFilter, TrafficRankItem, TrafficStatsReport } from "../types";

export type RangeOption = "1" | "3" | "7";
export type GroupBy = "service" | "host" | "process";
export type SortKey = "total" | "download" | "upload" | "proxy" | "connections" | "name";

export interface TrafficTableRow {
  rank: number;
  name: string;
  tag: string;
  total: string;
  proxy: string;
  rule: string;
  download: string;
  upload: string;
  share: string;
  connections: number;
}

const EMPTY_REPORT: TrafficStatsReport = {
  rangeDays: 1,
  groupBy: "host",
  filter: "all",
  totalUpload: 0,
  totalDownload: 0,
  totalBytes: 0,
  totalConnections: 0,
  proxyBytes: 0,
  streamingBytes: 0,
  matchProxyBytes: 0,
  items: [],
};

export function formatServiceTag(item: TrafficRankItem): string {
  if (item.serviceCategory === "streaming") {
    if (item.serviceRegion === "domestic") return t("traffic.tagStreamingDomestic");
    if (item.serviceRegion === "overseas") return t("traffic.tagStreamingOverseas");
    return t("traffic.tagStreaming");
  }
  return "";
}

export function formatItemRuleSummary(item: TrafficRankItem): string {
  const policy = item.lastPolicy || "";
  const rule = item.lastRule || "";
  if (policy && rule) return `${policy} (${rule})`;
  return policy || rule || "-";
}

function isIpLiteral(value: string): boolean {
  const v = value.trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return true;
  return v.includes(":");
}

export function buildTrafficRuleForItem(
  item: TrafficRankItem,
  groupBy: GroupBy,
  action: "DIRECT" | "REJECT",
): string {
  if (groupBy === "process") {
    return `PROCESS-NAME,${item.name},${action}`;
  }
  if (item.suggestedRuleDomain && !isIpLiteral(item.suggestedRuleDomain)) {
    return `DOMAIN-SUFFIX,${item.suggestedRuleDomain},${action}`;
  }
  if (isIpLiteral(item.name)) {
    const cidr = item.name.includes(":") ? `${item.name}/128` : `${item.name}/32`;
    return `IP-CIDR,${cidr},${action},no-resolve`;
  }
  return `DOMAIN-SUFFIX,${item.name},${action}`;
}

export interface TrafficControllerOptions {
  initialGroupBy?: GroupBy;
  initialSort?: DataTableSort | null;
}

export function createTrafficController(options: TrafficControllerOptions = {}) {
  const range = signal<RangeOption>("1");
  const groupBy = signal<GroupBy>(options.initialGroupBy ?? "service");
  const filter = signal<TrafficFilter>("all");
  const query = signal("");
  const sort = signal<DataTableSort | null>(
    options.initialSort ?? { key: "total", direction: "descending" },
  );
  const report = signal<TrafficStatsReport>(EMPTY_REPORT);
  const selectedName = signal<string | null>(null);
  const loading = signal(false);
  const refreshing = signal(false);
  const applyingRule = signal(false);
  let reqSeq = 0;

  const effectiveGroupBy = (): GroupBy => {
    const g = groupBy();
    if (!supportsProcessRouting && g === "process") return "host";
    return g;
  };

  const isProcessMode = () => effectiveGroupBy() === "process";

  const fetchStats = async (isPullRefresh = false) => {
    const seq = ++reqSeq;
    loading.set(true);
    if (isPullRefresh) refreshing.set(true);
    try {
      const s = sort();
      const sortKey = (s?.key as SortKey) || "total";
      const descending = (s?.direction ?? "descending") === "descending";
      const [res] = await Promise.all([
        api.trafficStats({
          rangeDays: Number(range()) as 1 | 3 | 7,
          groupBy: effectiveGroupBy(),
          filter: filter(),
          sortBy: sortKey,
          descending,
          query: query().trim(),
        }),
        refreshTrafficAlerts(false),
      ]);
      if (seq === reqSeq) {
        report.set(res);
      }
    } catch {
      // ignore transient error
    } finally {
      if (seq === reqSeq) {
        loading.set(false);
        refreshing.set(false);
      }
    }
  };

  effect(() => {
    range();
    groupBy();
    filter();
    query();
    sort();
    // Defer async fetch off the synchronous effect pass so `loading.set(true)`
    // does not write a signal from inside an active effect run.
    void Promise.resolve().then(() => fetchStats(false));
  });

  const columns = computed((): DataTableColumn[] => {
    const g = effectiveGroupBy();
    const nameTitle =
      g === "process"
        ? t("traffic.colProcess")
        : g === "service"
          ? t("traffic.colService")
          : t("traffic.colHost");
    return [
      { key: "rank", title: t("traffic.colRank"), width: 48, align: "end" },
      { key: "name", title: nameTitle, width: 220, grow: 1, sortable: true },
      { key: "tag", title: t("traffic.colCategory"), width: 108 },
      { key: "total", title: t("traffic.colTotal"), width: 100, align: "end", sortable: true },
      { key: "proxy", title: t("traffic.colProxy"), width: 112, align: "end", sortable: true },
      { key: "rule", title: t("traffic.colRule"), width: 170 },
      { key: "download", title: t("traffic.colDownload"), width: 96, align: "end", sortable: true },
      { key: "upload", title: t("traffic.colUpload"), width: 90, align: "end", sortable: true },
      { key: "share", title: t("traffic.colShare"), width: 68, align: "end" },
      {
        key: "connections",
        title: t("traffic.colConnections"),
        width: 72,
        align: "end",
        sortable: true,
      },
    ];
  });

  const rows = computed<TrafficTableRow[]>(() =>
    report().items.map((item, i) => ({
      rank: i + 1,
      name: item.name,
      tag: formatServiceTag(item) || "-",
      total: formatBytes(item.total),
      proxy:
        item.proxyBytes > 0
          ? `${formatBytes(item.proxyBytes)} (${item.proxyPct.toFixed(0)}%)`
          : "-",
      rule: formatItemRuleSummary(item),
      download: formatBytes(item.download),
      upload: formatBytes(item.upload),
      share: `${item.sharePct.toFixed(1)}%`,
      connections: item.connections,
    })),
  );

  const selectedItem = computed<TrafficRankItem | null>(() => {
    const name = selectedName();
    if (!name) return null;
    return report().items.find((i) => i.name === name) ?? null;
  });

  const selectedRowIndex = computed(() => {
    const name = selectedName();
    if (!name) return -1;
    return report().items.findIndex((i) => i.name === name);
  });

  const handleClear = async () => {
    try {
      await api.clearTrafficStats();
      selectedName.set(null);
      await fetchStats(false);
      showToast(t("traffic.statsCleared"), "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const copyRuleSnippet = async (action: "DIRECT" | "REJECT") => {
    const item = selectedItem();
    if (!item) return;
    const rule = buildTrafficRuleForItem(item, effectiveGroupBy(), action);
    await Clipboard.writeText(rule);
    showToast(t("traffic.ruleCopied", { rule }), "success");
  };

  const applyRuleSnippet = async (action: "DIRECT" | "REJECT") => {
    const item = selectedItem();
    if (!item || applyingRule()) return;
    applyingRule.set(true);
    try {
      const rule = buildTrafficRuleForItem(item, effectiveGroupBy(), action);
      await applyTrafficRule(rule);
    } finally {
      applyingRule.set(false);
    }
  };

  return {
    range,
    groupBy,
    filter,
    query,
    sort,
    report,
    alerts: trafficAlerts,
    selectedName,
    loading,
    refreshing,
    applyingRule,
    effectiveGroupBy,
    isProcessMode,
    fetchStats,
    columns,
    rows,
    selectedItem,
    selectedRowIndex,
    handleClear,
    copyRuleSnippet,
    applyRuleSnippet,
  };
}