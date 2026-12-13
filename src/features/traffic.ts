import { Clipboard, computed, effect, signal } from "nsh";
import type { DataTableColumn, DataTableSort } from "nsh/base";
import { t } from "nsh/i18n";
import { api, formatBytes } from "../api/native";
import { showToast, supportsProcessRouting } from "../store/appStore";
import type { TrafficRankItem, TrafficStatsReport } from "../types";

export type RangeOption = "1" | "3" | "7";
export type GroupBy = "host" | "process";
export type SortKey = "total" | "download" | "upload" | "connections" | "name";

export interface TrafficTableRow {
  rank: number;
  name: string;
  total: string;
  download: string;
  upload: string;
  share: string;
  connections: number;
}

const EMPTY_REPORT: TrafficStatsReport = {
  rangeDays: 1,
  groupBy: "host",
  totalUpload: 0,
  totalDownload: 0,
  totalBytes: 0,
  totalConnections: 0,
  items: [],
};

export function createTrafficController() {
  const range = signal<RangeOption>("1");
  const groupBy = signal<GroupBy>("host");
  const query = signal("");
  const sort = signal<DataTableSort | null>({ key: "total", direction: "descending" });
  const report = signal<TrafficStatsReport>(EMPTY_REPORT);
  const selectedName = signal<string | null>(null);
  const loading = signal(false);
  const refreshing = signal(false);
  let reqSeq = 0;

  const isHostMode = () => !supportsProcessRouting || groupBy() === "host";

  const fetchStats = async (isPullRefresh = false) => {
    const seq = ++reqSeq;
    loading.set(true);
    if (isPullRefresh) refreshing.set(true);
    try {
      const s = sort();
      const sortKey = (s?.key as SortKey) || "total";
      const descending = (s?.direction ?? "descending") === "descending";
      const res = await api.trafficStats({
        rangeDays: Number(range()) as 1 | 3 | 7,
        groupBy: isHostMode() ? "host" : "process",
        sortBy: sortKey,
        descending,
        query: query().trim(),
      });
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
    query();
    sort();
    void fetchStats(false);
  });

  const columns = computed<DataTableColumn[]>(() => [
    { key: "rank", title: t("traffic.colRank"), width: 52, align: "end" },
    {
      key: "name",
      title: isHostMode() ? t("traffic.colHost") : t("traffic.colProcess"),
      width: 280,
      grow: 1,
      sortable: true,
    },
    { key: "total", title: t("traffic.colTotal"), width: 112, align: "end", sortable: true },
    { key: "download", title: t("traffic.colDownload"), width: 112, align: "end", sortable: true },
    { key: "upload", title: t("traffic.colUpload"), width: 112, align: "end", sortable: true },
    { key: "share", title: t("traffic.colShare"), width: 82, align: "end" },
    {
      key: "connections",
      title: t("traffic.colConnections"),
      width: 84,
      align: "end",
      sortable: true,
    },
  ]);

  const rows = computed<TrafficTableRow[]>(() =>
    report().items.map((item, i) => ({
      rank: i + 1,
      name: item.name,
      total: formatBytes(item.total),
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
    const rule = isHostMode()
      ? `DOMAIN-SUFFIX,${item.name},${action}`
      : `PROCESS-NAME,${item.name},${action}`;
    await Clipboard.writeText(rule);
    showToast(t("traffic.ruleCopied", { rule }), "success");
  };

  return {
    range,
    groupBy,
    query,
    sort,
    report,
    selectedName,
    loading,
    refreshing,
    isHostMode,
    fetchStats,
    columns,
    rows,
    selectedItem,
    selectedRowIndex,
    handleClear,
    copyRuleSnippet,
  };
}
