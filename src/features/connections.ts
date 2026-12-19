import { computed, signal } from "nsh";
import type { DataTableColumn, DataTableSort } from "nsh/base";
import { t } from "nsh/i18n";
import { api, formatBytes, formatSpeed } from "../api/native";
import {
  connections,
  refreshConnections,
  showToast,
  supportsProcessRouting,
} from "../store/appStore";
import type { ConnectionItem } from "../types";

export type GroupMode = "process" | "host";
export type StatusFilter = "all" | "active" | "closed";

export interface ConnectionTableRow {
  id: string;
  seq: number;
  process: string;
  host: string;
  time: string;
  status: string;
  rule: string;
  uploadSpeed: string;
  downloadSpeed: string;
  upTotal: string;
  downTotal: string;
  inbound: string;
  network: string;
}

export function processDisplayName(c: ConnectionItem): string {
  const proc = (c.metadata.process || "").trim();
  if (proc) return proc;
  const path = (c.metadata.processPath || "").trim();
  if (path) {
    const parts = path.split("/");
    return parts[parts.length - 1] || path;
  }
  return t("common.unknownProcess");
}

export function hostDisplayName(c: ConnectionItem): string {
  if (c.metadata.host && c.metadata.host.trim()) return c.metadata.host.trim();
  if (c.metadata.destinationIP) return c.metadata.destinationIP;
  return "-";
}

export function formatClock(iso: string): string {
  if (!iso) return "--:--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 19) || "--:--:--";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function formatRuleSummary(c: ConnectionItem): string {
  const policy = c.chains.length > 0 ? c.chains[c.chains.length - 1] : "DIRECT";
  const rulePart = c.rulePayload ? `${c.rule}:${c.rulePayload}` : c.rule || "MATCH";
  return `${policy} (${rulePart})`;
}

export interface ConnectionsControllerOptions {
  initialStatusFilter?: StatusFilter;
}

export function createConnectionsController(options: ConnectionsControllerOptions = {}) {
  const groupMode = signal<GroupMode>(supportsProcessRouting ? "process" : "host");
  const selectedGroupKey = signal<string | null>(null);
  const statusFilter = signal<StatusFilter>(options.initialStatusFilter ?? "all");
  const query = signal("");
  const sort = signal<DataTableSort | null>({ key: "seq", direction: "descending" });
  const selectedConnId = signal<string | null>(null);
  const refreshing = signal(false);

  const handleRefresh = async () => {
    refreshing.set(true);
    try {
      await refreshConnections(true);
    } finally {
      refreshing.set(false);
    }
  };

  const tableColumns = computed((): DataTableColumn[] => [
    { key: "seq", title: t("connections.colId"), width: 54, align: "end", sortable: true },
    ...(supportsProcessRouting
      ? [{ key: "process", title: t("connections.colProcess"), width: 150, sortable: true }]
      : []),
    { key: "host", title: t("connections.colHost"), width: 190, sortable: true },
    { key: "time", title: t("connections.colTime"), width: 78, sortable: true },
    { key: "status", title: t("connections.colStatus"), width: 84, sortable: true },
    { key: "rule", title: t("connections.colRule"), width: 200, sortable: true },
    { key: "uploadSpeed", title: t("connections.colUpSpeed"), width: 88, align: "end", sortable: true },
    {
      key: "downloadSpeed",
      title: t("connections.colDownSpeed"),
      width: 88,
      align: "end",
      sortable: true,
    },
    { key: "upTotal", title: t("connections.colUpTotal"), width: 84, align: "end", sortable: true },
    {
      key: "downTotal",
      title: t("connections.colDownTotal"),
      width: 84,
      align: "end",
      sortable: true,
    },
    { key: "inbound", title: t("connections.colInbound"), width: 76 },
    { key: "network", title: t("connections.colProtocol"), width: 68 },
  ]);

  const groupFacets = computed(() => {
    const mode = groupMode();
    const sf = statusFilter();
    const counts = new Map<string, { name: string; total: number; active: number }>();
    for (const c of connections()) {
      if (sf === "active" && c.status !== "active") continue;
      if (sf === "closed" && c.status !== "closed") continue;
      const key = mode === "process" ? processDisplayName(c) : hostDisplayName(c);
      const entry = counts.get(key) ?? { name: key, total: 0, active: 0 };
      entry.total += 1;
      if (c.status === "active") entry.active += 1;
      counts.set(key, entry);
    }
    return [...counts.values()].sort((a, b) => {
      if (b.active !== a.active) return b.active - a.active;
      if (b.total !== a.total) return b.total - a.total;
      return a.name.localeCompare(b.name);
    });
  });

  const filteredConnections = computed(() => {
    const q = query().trim().toLowerCase();
    const sf = statusFilter();
    const gk = selectedGroupKey();
    const gm = groupMode();

    const list = connections().filter((c) => {
      if (sf === "active" && c.status !== "active") return false;
      if (sf === "closed" && c.status !== "closed") return false;
      if (gk !== null) {
        const key = gm === "process" ? processDisplayName(c) : hostDisplayName(c);
        if (key !== gk) return false;
      }
      if (q) {
        const hay = [
          processDisplayName(c),
          hostDisplayName(c),
          c.metadata.destinationIP,
          c.metadata.type,
          c.metadata.network,
          c.rule,
          c.rulePayload,
          ...c.chains,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const s = sort();
    if (s) {
      const dir = s.direction === "ascending" ? 1 : -1;
      list.sort((a, b) => {
        switch (s.key) {
          case "seq":
          case "time":
            return (a.seq - b.seq) * dir;
          case "process":
            return processDisplayName(a).localeCompare(processDisplayName(b)) * dir;
          case "host":
            return hostDisplayName(a).localeCompare(hostDisplayName(b)) * dir;
          case "status":
            return a.status.localeCompare(b.status) * dir;
          case "rule":
            return formatRuleSummary(a).localeCompare(formatRuleSummary(b)) * dir;
          case "uploadSpeed":
            return (a.uploadSpeed - b.uploadSpeed) * dir;
          case "downloadSpeed":
            return (a.downloadSpeed - b.downloadSpeed) * dir;
          case "upTotal":
            return (a.upload - b.upload) * dir;
          case "downTotal":
            return (a.download - b.download) * dir;
          default:
            return b.seq - a.seq;
        }
      });
    }

    return list;
  });

  const tableRows = computed<ConnectionTableRow[]>(() =>
    filteredConnections().map((c) => ({
      id: c.id,
      seq: c.seq,
      process: processDisplayName(c),
      host: hostDisplayName(c),
      time: formatClock(c.start),
      status: c.status === "active" ? t("status.active") : t("status.closed"),
      rule: formatRuleSummary(c),
      uploadSpeed: formatSpeed(c.uploadSpeed),
      downloadSpeed: formatSpeed(c.downloadSpeed),
      upTotal: formatBytes(c.upload),
      downTotal: formatBytes(c.download),
      inbound: (c.metadata.type || "TUN").toUpperCase(),
      network: (c.metadata.network || "TCP").toUpperCase(),
    })),
  );

  const selectedConn = computed<ConnectionItem | null>(() => {
    const id = selectedConnId();
    if (!id) return null;
    return connections().find((c) => c.id === id) ?? null;
  });

  const selectedRowIndex = computed(() => {
    const id = selectedConnId();
    if (!id) return -1;
    return filteredConnections().findIndex((c) => c.id === id);
  });

  const activeCount = computed(() => connections().filter((c) => c.status === "active").length);
  const closedCount = computed(() => connections().filter((c) => c.status === "closed").length);

  const handleCloseAll = async () => {
    try {
      await api.closeAllConnections();
      await refreshConnections(true);
      showToast(t("toast.allConnsClosed"), "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleClearClosed = async () => {
    try {
      await api.clearClosedConnections();
      await refreshConnections(true);
      showToast(t("toast.closedHistoryCleared"), "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleCloseOne = async (id: string) => {
    try {
      await api.closeConnection(id);
      await refreshConnections(true);
      showToast(t("toast.connClosed"), "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return {
    groupMode,
    selectedGroupKey,
    statusFilter,
    query,
    sort,
    selectedConnId,
    refreshing,
    handleRefresh,
    tableColumns,
    groupFacets,
    filteredConnections,
    tableRows,
    selectedConn,
    selectedRowIndex,
    activeCount,
    closedCount,
    handleCloseAll,
    handleClearClosed,
    handleCloseOne,
  };
}
