import { computed, platform, Scroll, signal, Text, View } from "nsh";
import { Button, DataTable } from "nsh/base";
import type { DataTableColumn, DataTableSort } from "nsh/base";
import { api, formatBytes, formatSpeed } from "../api/native";
import {
  connections,
  connectionsPaused,
  connectionsTotals,
  refreshConnections,
  showToast,
  telemetry,
} from "../store/appStore";
import type { ConnectionItem } from "../types";
import {
  ActionButton,
  Card,
  DetailRow,
  EmptyState,
  Icon,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
} from "../ui";

type SubView = "connections" | "logs";
type GroupMode = "process" | "host";
type StatusFilter = "all" | "active" | "closed";
type LogFilter = "all" | "info" | "warning" | "error";

interface TableRow {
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
  rawUploadSpeed: number;
  rawDownloadSpeed: number;
  rawUpload: number;
  rawDownload: number;
  isActive: boolean;
}

function processDisplayName(c: ConnectionItem): string {
  const proc = (c.metadata.process || "").trim();
  if (proc) return proc;
  const path = (c.metadata.processPath || "").trim();
  if (path) {
    const parts = path.split("/");
    return parts[parts.length - 1] || path;
  }
  return "Unknown";
}

function hostDisplayName(c: ConnectionItem): string {
  if (c.metadata.host && c.metadata.host.trim()) return c.metadata.host.trim();
  if (c.metadata.destinationIP) return c.metadata.destinationIP;
  return "-";
}

function formatClock(iso: string): string {
  if (!iso) return "--:--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 19) || "--:--:--";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function formatRuleSummary(c: ConnectionItem): string {
  const policy = c.chains.length > 0 ? c.chains[c.chains.length - 1] : "DIRECT";
  const rulePart = c.rulePayload ? `${c.rule}:${c.rulePayload}` : c.rule || "MATCH";
  return `${policy} (${rulePart})`;
}

const TABLE_COLUMNS: DataTableColumn[] = [
  { key: "seq", title: "ID", width: 52, align: "end", sortable: true },
  { key: "process", title: "进程", width: 150, sortable: true },
  { key: "host", title: "主机", width: 190, sortable: true },
  { key: "time", title: "时间", width: 78, sortable: true },
  { key: "status", title: "状态", width: 68, sortable: true },
  { key: "rule", title: "命中规则", width: 200, sortable: true },
  { key: "uploadSpeed", title: "上传速率", width: 88, align: "end", sortable: true },
  { key: "downloadSpeed", title: "下载速率", width: 88, align: "end", sortable: true },
  { key: "upTotal", title: "总上传", width: 84, align: "end", sortable: true },
  { key: "downTotal", title: "总下载", width: 84, align: "end", sortable: true },
  { key: "inbound", title: "入站", width: 76 },
  { key: "network", title: "协议", width: 60 },
];

export function ConnectionsScreen() {
  const subView = signal<SubView>("connections");
  const groupMode = signal<GroupMode>("process");
  const selectedGroupKey = signal<string | null>(null); // null = All
  const statusFilter = signal<StatusFilter>("all");
  const query = signal("");
  const sort = signal<DataTableSort | null>({ key: "seq", direction: "descending" });
  const selectedConnId = signal<string | null>(null);
  const logLevel = signal<LogFilter>("all");

  // Counts grouped by Process or Host for the left sidebar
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

  // Filtered & sorted connections matching left facet + status + search + table sort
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
            return (b.seq - a.seq);
        }
      });
    }

    return list;
  });

  const tableRows = computed<TableRow[]>(() =>
    filteredConnections().map((c) => ({
      id: c.id,
      seq: c.seq,
      process: processDisplayName(c),
      host: hostDisplayName(c),
      time: formatClock(c.start),
      status: c.status === "active" ? "活跃" : "已关闭",
      rule: formatRuleSummary(c),
      uploadSpeed: formatSpeed(c.uploadSpeed),
      downloadSpeed: formatSpeed(c.downloadSpeed),
      upTotal: formatBytes(c.upload),
      downTotal: formatBytes(c.download),
      inbound: (c.metadata.type || "TUN").toUpperCase(),
      network: (c.metadata.network || "TCP").toUpperCase(),
      rawUploadSpeed: c.uploadSpeed,
      rawDownloadSpeed: c.downloadSpeed,
      rawUpload: c.upload,
      rawDownload: c.download,
      isActive: c.status === "active",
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

  const filteredLogs = computed(() => {
    const q = query().trim().toLowerCase();
    const lvl = logLevel();
    return telemetry()
      .logs.filter((entry) => {
        if (lvl !== "all" && entry.level.toLowerCase() !== lvl) return false;
        if (q && !entry.payload.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(-200)
      .reverse();
  });

  const activeCount = computed(() => connections().filter((c) => c.status === "active").length);
  const closedCount = computed(() => connections().filter((c) => c.status === "closed").length);

  const handleCloseAll = async () => {
    try {
      await api.closeAllConnections();
      await refreshConnections(true);
      showToast("已断开全部活跃连接", "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleClearClosed = async () => {
    try {
      await api.clearClosedConnections();
      await refreshConnections(true);
      showToast("已清空历史记录", "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleCloseOne = async (id: string) => {
    try {
      await api.closeConnection(id);
      await refreshConnections(true);
      showToast("已断开该连接", "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleClearLogs = async () => {
    await api.clearLogs();
    showToast("日志已清空", "info");
  };

  const levelTone = (lvl: string) => {
    switch (lvl.toLowerCase()) {
      case "error":
        return "text-destructive";
      case "warning":
        return "text-warning";
      case "debug":
        return "text-muted-foreground";
      default:
        return "text-primary";
    }
  };

  return (
    <View class="flex-1 min-h-0">
      {/* Top Toolbar Strip */}
      <View class="px-6 pt-1 pb-3 gap-2.5 border-b border-border">
        <View class="flex-row items-center justify-between gap-3 flex-wrap">
          <View class="flex-row items-center gap-2.5 flex-wrap">
            <View class="w-44">
              <SegmentedControl<SubView>
                compact
                options={[
                  { value: "connections", label: `连接 ${connections().length}` },
                  { value: "logs", label: `日志 ${telemetry().logs.length}` },
                ]}
                value={subView}
                onChange={(v) => subView.set(v)}
              />
            </View>

            <If when={subView() === "connections"}>
              <View class="w-56">
                <SegmentedControl<StatusFilter>
                  compact
                  options={[
                    { value: "all", label: "全部" },
                    { value: "active", label: `活跃 ${activeCount()}` },
                    { value: "closed", label: `关闭 ${closedCount()}` },
                  ]}
                  value={statusFilter}
                  onChange={(v) => statusFilter.set(v)}
                />
              </View>
            </If>
          </View>

          <View class="flex-row items-center gap-2 flex-wrap flex-1 justify-end min-w-[240px]">
            <TextField
              search
              value={query()}
              onChange={(v) => query.set(v)}
              placeholder={
                subView() === "connections"
                  ? "搜索进程、主机、规则、链路…"
                  : "按关键词过滤日志…"
              }
              class="flex-1 max-w-[260px]"
            />

            <If
              when={subView() === "connections"}
              else={
                <ActionButton
                  label="清空日志"
                  size="sm"
                  onPress={() => void handleClearLogs()}
                />
              }
            >
              <ActionButton
                label={connectionsPaused() ? "继续" : "暂停"}
                icon={connectionsPaused() ? "play" : "stop"}
                size="sm"
                onPress={() => connectionsPaused.update((v) => !v)}
              />
              <If when={closedCount() > 0}>
                <ActionButton
                  label="清历史"
                  size="sm"
                  onPress={() => void handleClearClosed()}
                />
              </If>
              <ActionButton
                label="断开全部"
                variant="danger"
                size="sm"
                onPress={() => void handleCloseAll()}
              />
            </If>
          </View>
        </View>
      </View>

      {/* Main Connections Workspace (Stash Mac Master-Detail Split + DataTable + Bottom Inspector) */}
      <If when={subView() === "connections"}>
        <View class="flex-1 min-h-0 flex-row">
          {/* Left Process / Host Filter Sidebar (Desktop) */}
          <If when={platform.desktop}>
            <View class="w-52 border-r border-border bg-card/50 flex-col">
              <View class="p-2.5 border-b border-border">
                <SegmentedControl<GroupMode>
                  compact
                  options={[
                    { value: "process", label: "按进程" },
                    { value: "host", label: "按主机" },
                  ]}
                  value={groupMode}
                  onChange={(m) => {
                    groupMode.set(m);
                    selectedGroupKey.set(null);
                  }}
                />
              </View>

              <Scroll class="flex-1" contentClass="p-2 gap-0.5">
                <Text class="px-2.5 pt-1 pb-1 text-[11px] font-semibold text-muted-foreground">
                  {groupMode() === "process" ? "客户端进程" : "目标主机"}
                </Text>

                {/* All row */}
                <Button
                  selected={selectedGroupKey() === null}
                  onPress={() => selectedGroupKey.set(null)}
                  class={`h-8 flex-row items-center justify-between rounded-(--radius) px-2.5 transition-colors duration-150 ${
                    selectedGroupKey() === null
                      ? "bg-primary"
                      : "hover:bg-accent"
                  }`}
                >
                  <Text
                    class={`text-xs font-medium ${
                      selectedGroupKey() === null
                        ? "text-primary-foreground font-semibold"
                        : "text-foreground"
                    }`}
                  >
                    全部
                  </Text>
                  <Text
                    class={`text-[11px] tabular-nums ${
                      selectedGroupKey() === null
                        ? "text-primary-foreground/90"
                        : "text-muted-foreground"
                    }`}
                  >
                    {String(connections().length)}
                  </Text>
                </Button>

                <Each of={groupFacets()} key={(f) => f.name}>
                  {(facet) => {
                    const isSel = () => selectedGroupKey() === facet().name;
                    return (
                      <Button
                        selected={isSel()}
                        onPress={() => selectedGroupKey.set(facet().name)}
                        class={`h-8 flex-row items-center justify-between gap-2 rounded-(--radius) px-2.5 transition-colors duration-150 ${
                          isSel() ? "bg-primary" : "hover:bg-accent"
                        }`}
                      >
                        <View class="flex-row items-center gap-2 flex-1 min-w-0">
                          <Icon
                            name={groupMode() === "process" ? "layers" : "globe"}
                            size={13}
                            tone={isSel() ? "primaryForeground" : "muted"}
                          />
                          <Text
                            class={`flex-1 line-clamp-1 text-xs ${
                              isSel()
                                ? "font-semibold text-primary-foreground"
                                : "text-foreground"
                            }`}
                          >
                            {facet().name}
                          </Text>
                        </View>
                        <Text
                          class={`text-[11px] tabular-nums ${
                            isSel()
                              ? "text-primary-foreground/90"
                              : "text-muted-foreground"
                          }`}
                        >
                          {String(facet().total)}
                        </Text>
                      </Button>
                    );
                  }}
                </Each>
              </Scroll>

              {/* Sidebar Total Traffic Footer */}
              <View class="px-3 py-2.5 border-t border-border gap-0.5">
                <Text class="text-[11px] text-muted-foreground tabular-nums">
                  累计下行 {formatBytes(connectionsTotals().down)}
                </Text>
                <Text class="text-[11px] text-muted-foreground tabular-nums">
                  累计上行 {formatBytes(connectionsTotals().up)}
                </Text>
              </View>
            </View>
          </If>

          {/* Right Pane: Native Virtualized DataTable + Bottom Stash-Style Inspector */}
          <View class="flex-1 min-w-0 min-h-0">
            {/* Upper Table */}
            <View class="flex-1 min-h-0">
              <DataTable<TableRow>
                columns={TABLE_COLUMNS}
                data={tableRows()}
                stripe
                resizableColumns
                rowSelectable
                columnSelectable={false}
                rowHeight={28}
                headerHeight={30}
                fontSize={12}
                sort={sort()}
                selection={
                  selectedRowIndex() >= 0 ? { row: selectedRowIndex() } : null
                }
                onSortChange={({ sort: next }) => sort.set(next)}
                onRowPress={({ row }) => {
                  const item = filteredConnections()[row];
                  if (item) selectedConnId.set(item.id);
                }}
                onSelectionChange={({ selection }) => {
                  if (selection && typeof selection.row === "number") {
                    const item = filteredConnections()[selection.row];
                    if (item) selectedConnId.set(item.id);
                  } else {
                    selectedConnId.set(null);
                  }
                }}
                classes={{
                  root: "flex-1 bg-background",
                  header: "bg-card border-b border-border",
                  headerCell: "px-2.5 text-[11px] font-semibold text-muted-foreground",
                  row: "border-b border-border/50",
                  rowOdd: "bg-card/45",
                  rowHover: "bg-accent/70",
                  rowSelected: "bg-primary text-primary-foreground",
                  cell: "px-2.5 text-xs tabular-nums",
                  empty: "flex-1 items-center justify-center p-8",
                }}
                empty={
                  <EmptyState
                    icon="activity"
                    title="暂无连接记录"
                    description="启动代理并产生网络流量后，这里会按进程与主机实时展示每个连接的命中规则、实时速率、总流量、协议与状态。"
                  />
                }
                class="flex-1"
              />
            </View>

            {/* Bottom Inspector Panel (appears when a connection row is selected — Stash Mac style) */}
            <If when={selectedConn()}>
              {(conn) => (
                <View class="border-t border-border bg-card px-5 py-3.5 gap-3">
                  {/* Inspector Header */}
                  <View class="flex-row items-center justify-between gap-3 flex-wrap">
                    <View class="flex-row items-center gap-2.5 flex-1 min-w-[200px]">
                      <View class="size-8 rounded-(--radius) bg-surface-elevated border border-border items-center justify-center">
                        <Icon name="activity" size={15} tone="primary" />
                      </View>
                      <View class="flex-1 min-w-0 gap-0.5">
                        <View class="flex-row items-center gap-2">
                          <Text class="text-[14px] font-semibold text-foreground">
                            {processDisplayName(conn())}
                          </Text>
                          <StatusPill
                            label={conn().status === "active" ? "活跃" : "已关闭"}
                            tone={conn().status === "active" ? "success" : "neutral"}
                          />
                          <Text class="text-[11px] text-muted-foreground tabular-nums">
                            #{conn().seq}
                          </Text>
                        </View>
                        <Text
                          class="line-clamp-1 text-xs text-muted-foreground"
                          style={{ fontFamily: "Menlo" }}
                        >
                          {hostDisplayName(conn())}:{conn().metadata.destinationPort || "-"}
                        </Text>
                      </View>
                    </View>

                    <View class="flex-row items-center gap-2">
                      <If when={conn().status === "active"}>
                        <ActionButton
                          label="断开连接"
                          variant="danger"
                          size="sm"
                          onPress={() => void handleCloseOne(conn().id)}
                        />
                      </If>
                      <ActionButton
                        label="收起详情"
                        variant="ghost"
                        size="sm"
                        onPress={() => selectedConnId.set(null)}
                      />
                    </View>
                  </View>

                  {/* Multi-Column Stash Inspector Cards */}
                  <View class="flex-row flex-wrap gap-2.5">
                    <InspectorBox title="基础信息">
                      <DetailRow
                        label="入站类型"
                        value={(conn().metadata.type || "TUN").toUpperCase()}
                      />
                      <DetailRow
                        label="网络协议"
                        value={(conn().metadata.network || "TCP").toUpperCase()}
                      />
                      <DetailRow label="开始时间" value={formatClock(conn().start)} />
                    </InspectorBox>

                    <InspectorBox title="流量与速率">
                      <DetailRow
                        label="实时速率"
                        value={`↑ ${formatSpeed(conn().uploadSpeed)} · ↓ ${formatSpeed(conn().downloadSpeed)}`}
                      />
                      <DetailRow
                        label="峰值速率"
                        value={`↑ ${formatSpeed(conn().maxUploadSpeed)} · ↓ ${formatSpeed(conn().maxDownloadSpeed)}`}
                      />
                      <DetailRow
                        label="累计流量"
                        value={`↑ ${formatBytes(conn().upload)} · ↓ ${formatBytes(conn().download)}`}
                      />
                    </InspectorBox>

                    <InspectorBox title="分流与链路">
                      <DetailRow
                        label="命中规则"
                        value={
                          conn().rulePayload
                            ? `${conn().rule} (${conn().rulePayload})`
                            : conn().rule || "MATCH"
                        }
                      />
                      <DetailRow
                        label="代理链路"
                        value={[...conn().chains].reverse().join(" → ") || "DIRECT"}
                      />
                      <DetailRow label="DNS 模式" value={conn().metadata.dnsMode || "-"} />
                    </InspectorBox>

                    <InspectorBox title="地址信息">
                      <DetailRow
                        label="源地址"
                        value={`${conn().metadata.sourceIP || "-"}:${conn().metadata.sourcePort || "-"}`}
                      />
                      <DetailRow
                        label="目标 IP"
                        value={`${conn().metadata.destinationIP || "-"}:${conn().metadata.destinationPort || "-"}`}
                      />
                      <DetailRow
                        label="进程路径"
                        value={conn().metadata.processPath || processDisplayName(conn())}
                      />
                    </InspectorBox>
                  </View>
                </View>
              )}
            </If>
          </View>
        </View>
      </If>

      {/* Realtime Logs Stream */}
      <If when={subView() === "logs"}>
        <Scroll class="flex-1" contentClass="px-6 pt-3 pb-10 gap-3">
          <View class="w-72">
            <SegmentedControl<LogFilter>
              compact
              options={[
                { value: "all", label: "全部" },
                { value: "info", label: "Info" },
                { value: "warning", label: "Warning" },
                { value: "error", label: "Error" },
              ]}
              value={logLevel}
              onChange={(v) => logLevel.set(v)}
            />
          </View>

          <If
            when={filteredLogs().length > 0}
            else={
              <EmptyState
                icon="activity"
                title="暂无内核日志"
                description="mihomo 核心运行后，系统会自动实时采集并展示内核运行日志。"
              />
            }
          >
            <Card class="p-3 bg-code-bg gap-1">
              <Each of={filteredLogs()} key={(l) => l.id}>
                {(entry) => (
                  <View class="flex-row items-start gap-2 py-1 border-b border-border">
                    <Text
                      class={`text-[11px] font-bold uppercase w-14 ${levelTone(entry().level)}`}
                      style={{ fontFamily: "Menlo" }}
                    >
                      {entry().level}
                    </Text>
                    <Text
                      class="flex-1 text-xs text-code-foreground"
                      style={{ fontFamily: "Menlo" }}
                    >
                      {entry().payload}
                    </Text>
                  </View>
                )}
              </Each>
            </Card>
          </If>
        </Scroll>
      </If>
    </View>
  );
}

function InspectorBox(props: { title: string; children: any }) {
  return (
    <View class="flex-1 min-w-[200px] rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1">
      <Text class="text-[11px] font-semibold uppercase text-muted-foreground pb-0.5">
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}