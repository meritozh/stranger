import { Clipboard, computed, List, platform, safeAreaInsets, Scroll, signal, Text, View } from "nsh";
import { Button, DataTable } from "nsh/base";
import type { DataTableColumn, DataTableSort } from "nsh/base";
import { t } from "nsh/i18n";
import { api, formatBytes, formatSpeed } from "../api/native";
import {
  connections,
  connectionsPaused,
  connectionsTotals,
  openQuickRuleModal,
  refreshConnections,
  showToast,
  supportsProcessRouting,
} from "../store/appStore";
import type { ConnectionItem } from "../types";
import type { ContextMenuEntry } from "../ui";
import {
  ActionButton,
  BottomSheet,
  DetailRow,
  EmptyState,
  Icon,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  openTableContextMenu,
  RowContextMenu,
  SegmentedControl,
  SelectField,
  StatusPill,
  TextField,
  triggerSelectionHaptic,
} from "../ui";

type GroupMode = "process" | "host";
type StatusFilter = "all" | "active" | "closed";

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
}

function processDisplayName(c: ConnectionItem): string {
  const proc = (c.metadata.process || "").trim();
  if (proc) return proc;
  const path = (c.metadata.processPath || "").trim();
  if (path) {
    const parts = path.split("/");
    return parts[parts.length - 1] || path;
  }
  return t("common.unknownProcess");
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

export function ConnectionsScreen() {
  const insets = safeAreaInsets();
  const groupMode = signal<GroupMode>(supportsProcessRouting ? "process" : "host");
  const selectedGroupKey = signal<string | null>(null);
  const statusFilter = signal<StatusFilter>("all");
  const query = signal("");
  const sort = signal<DataTableSort | null>({ key: "seq", direction: "descending" });
  const selectedConnId = signal<string | null>(null);
  const refreshing = signal(false);

  const handleMobileRefresh = async () => {
    refreshing.set(true);
    try {
      await refreshConnections(true);
    } finally {
      refreshing.set(false);
    }
  };

  const tableColumns = computed<DataTableColumn[]>(() => [
    { key: "seq", title: t("connections.colId"), width: 54, align: "end", sortable: true },
    ...(supportsProcessRouting
      ? [{ key: "process", title: t("connections.colProcess"), width: 150, sortable: true }]
      : []),
    { key: "host", title: t("connections.colHost"), width: 190, sortable: true },
    { key: "time", title: t("connections.colTime"), width: 78, sortable: true },
    { key: "status", title: t("connections.colStatus"), width: 84, sortable: true },
    { key: "rule", title: t("connections.colRule"), width: 200, sortable: true },
    { key: "uploadSpeed", title: t("connections.colUpSpeed"), width: 88, align: "end", sortable: true },
    { key: "downloadSpeed", title: t("connections.colDownSpeed"), width: 88, align: "end", sortable: true },
    { key: "upTotal", title: t("connections.colUpTotal"), width: 84, align: "end", sortable: true },
    { key: "downTotal", title: t("connections.colDownTotal"), width: 84, align: "end", sortable: true },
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

  const tableRows = computed<TableRow[]>(() =>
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

  return (
    <If
      when={platform.desktop}
      else={
        <View class="flex-1 min-h-0 border-t border-border">
          <View class="px-4 py-2.5 gap-2.5 border-b border-border">
            <SegmentedControl<StatusFilter>
              compact
              fullWidth
              options={[
                { value: "all", label: t("common.all") },
                { value: "active", label: t("connections.filterActive", { count: activeCount() }) },
                { value: "closed", label: t("connections.filterClosed", { count: closedCount() }) },
              ]}
              value={statusFilter}
              onChange={(v) => statusFilter.set(v)}
            />

            <View class="flex-row items-center gap-2">
              <TextField
                search
                returnKeyType="search"
                value={query()}
                onChange={(v) => query.set(v)}
                placeholder={
                  supportsProcessRouting
                    ? t("connections.searchPlaceholder")
                    : t("connections.searchPlaceholderHostOnly")
                }
                class="flex-1 min-w-0"
              />
              <SelectField<string>
                compact
                options={[
                  { value: "__ALL__", label: t("connections.allHosts") },
                  ...groupFacets()
                    .slice(0, 30)
                    .map((f) => ({ value: f.name, label: `${f.name} (${f.total})` })),
                ]}
                value={() => selectedGroupKey() ?? "__ALL__"}
                onChange={(v) => selectedGroupKey.set(v === "__ALL__" ? null : v)}
                accessibilityLabel={t("connections.facetHosts")}
                widthClass="w-32"
              />
            </View>

            <View class="flex-row items-center justify-between gap-2 flex-wrap">
              <Text class="text-xs text-muted-foreground tabular-nums">
                ↓ {formatBytes(connectionsTotals().down)} · ↑ {formatBytes(connectionsTotals().up)}
              </Text>
              <View class="flex-row items-center gap-1.5 flex-wrap">
                <ActionButton
                  label={connectionsPaused() ? t("connections.resume") : t("connections.pause")}
                  icon={connectionsPaused() ? "play" : "stop"}
                  size="sm"
                  onPress={() => connectionsPaused.update((v) => !v)}
                />
                <If when={closedCount() > 0}>
                  <ActionButton
                    label={t("connections.clearHistory")}
                    size="sm"
                    onPress={() => void handleClearClosed()}
                  />
                </If>
                <ActionButton
                  label={t("connections.closeAll")}
                  variant="danger"
                  size="sm"
                  onPress={() => void handleCloseAll()}
                />
              </View>
            </View>
          </View>

          <List<ConnectionItem>
            each={filteredConnections()}
            keyExtractor={(c) => c.id}
            estimatedItemSize={84}
            keyboardDismissMode="on-drag"
            refreshing={refreshing()}
            onRefresh={() => void handleMobileRefresh()}
            class="flex-1 min-h-0"
            contentClass="px-4 pt-3 gap-2.5"
            contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
            scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
            empty={
              <View class="pt-4">
                <EmptyState
                  icon="activity"
                  title={t("connections.emptyTitle")}
                  description={
                    supportsProcessRouting
                      ? t("connections.emptyDesc")
                      : t("connections.emptyDescHostOnly")
                  }
                />
              </View>
            }
          >
            {(c) => (
              <Button
                selected={selectedConnId() === c().id}
                onPress={() => {
                  triggerSelectionHaptic();
                  selectedConnId.set(c().id);
                }}
                class={`rounded-(--radius-card) border p-3.5 gap-1.5 active:bg-accent transition-colors duration-150 ${
                  selectedConnId() === c().id
                    ? "border-primary bg-primary/8"
                    : "border-border bg-card"
                }`}
              >
                <View class="flex-row items-center justify-between gap-2">
                  <Text class="flex-1 min-w-0 line-clamp-1 text-[14px] font-semibold text-foreground">
                    {hostDisplayName(c())}
                  </Text>
                  <View class="flex-row items-center gap-1.5">
                    <StatusPill
                      label={c().status === "active" ? t("status.active") : t("status.closed")}
                      tone={c().status === "active" ? "success" : "neutral"}
                    />
                    <Text class="text-[11px] text-muted-foreground tabular-nums">
                      #{c().seq}
                    </Text>
                  </View>
                </View>

                <View class="flex-row items-center justify-between gap-2">
                  <Text class="flex-1 min-w-0 line-clamp-1 text-xs text-muted-foreground">
                    {formatRuleSummary(c())}
                  </Text>
                  <Text class="text-[11px] text-muted-foreground tabular-nums">
                    {(c().metadata.type || "TUN").toUpperCase()} ·{" "}
                    {(c().metadata.network || "TCP").toUpperCase()}
                  </Text>
                </View>

                <View class="flex-row items-center justify-between gap-2 pt-0.5">
                  <Text class="text-xs font-medium text-primary tabular-nums">
                    ↓ {formatSpeed(c().downloadSpeed)} · ↑ {formatSpeed(c().uploadSpeed)}
                  </Text>
                  <Text class="text-[11px] text-muted-foreground tabular-nums">
                    {formatBytes(c().download + c().upload)} · {formatClock(c().start)}
                  </Text>
                </View>
              </Button>
            )}
          </List>

          <BottomSheet
            open={selectedConn() !== null}
            onClose={() => selectedConnId.set(null)}
            accessibilityLabel={t("connections.boxInfo")}
          >
            <If when={selectedConn()}>
              {(conn) => (
                <View class="gap-3">
                  <View class="flex-row items-center gap-2.5">
                    <View class="size-9 rounded-(--radius) bg-card border border-border items-center justify-center">
                      <Icon name="activity" size={16} tone="primary" />
                    </View>
                    <View class="flex-1 min-w-0 gap-0.5">
                      <View class="flex-row items-center gap-2">
                        <Text class="flex-1 min-w-0 line-clamp-1 text-[15px] font-semibold text-foreground">
                          {hostDisplayName(conn())}
                        </Text>
                        <StatusPill
                          label={conn().status === "active" ? t("status.active") : t("status.closed")}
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
                        {conn().metadata.destinationIP || "-"}:{conn().metadata.destinationPort || "-"} ·{" "}
                        {(conn().metadata.network || "TCP").toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <Scroll
                    style={{ maxHeight: 340 }}
                    keyboardDismissMode="on-drag"
                    contentClass="gap-2.5"
                  >
                    <InspectorBox title={t("connections.boxInfo")}>
                      <DetailRow
                        label={t("connections.inboundType")}
                        value={(conn().metadata.type || "TUN").toUpperCase()}
                      />
                      <DetailRow
                        label={t("connections.networkProto")}
                        value={(conn().metadata.network || "TCP").toUpperCase()}
                      />
                      <DetailRow label={t("connections.startTime")} value={formatClock(conn().start)} />
                    </InspectorBox>

                    <InspectorBox title={t("connections.boxTraffic")}>
                      <DetailRow
                        label={t("connections.liveSpeed")}
                        value={`↑ ${formatSpeed(conn().uploadSpeed)} · ↓ ${formatSpeed(conn().downloadSpeed)}`}
                      />
                      <DetailRow
                        label={t("connections.peakSpeed")}
                        value={`↑ ${formatSpeed(conn().maxUploadSpeed)} · ↓ ${formatSpeed(conn().maxDownloadSpeed)}`}
                      />
                      <DetailRow
                        label={t("connections.totalTraffic")}
                        value={`↑ ${formatBytes(conn().upload)} · ↓ ${formatBytes(conn().download)}`}
                      />
                    </InspectorBox>

                    <InspectorBox title={t("connections.boxRouting")}>
                      <DetailRow
                        label={t("connections.matchedRule")}
                        value={
                          conn().rulePayload
                            ? `${conn().rule} (${conn().rulePayload})`
                            : conn().rule || "MATCH"
                        }
                      />
                      <DetailRow
                        label={t("connections.proxyChain")}
                        value={[...conn().chains].reverse().join(" → ") || "DIRECT"}
                      />
                      <DetailRow
                        label={t("connections.dnsMode")}
                        value={conn().metadata.dnsMode || "-"}
                      />
                    </InspectorBox>

                    <InspectorBox title={t("connections.boxAddress")}>
                      <DetailRow
                        label={t("connections.sourceAddr")}
                        value={`${conn().metadata.sourceIP || "-"}:${conn().metadata.sourcePort || "-"}`}
                      />
                      <DetailRow
                        label={t("connections.destIp")}
                        value={`${conn().metadata.destinationIP || "-"}:${conn().metadata.destinationPort || "-"}`}
                      />
                    </InspectorBox>
                  </Scroll>

                  <View class="gap-2">
                    <View class="flex-row items-center gap-2">
                      <View class="flex-1">
                        <ActionButton
                          fullWidth
                          label={t("customRules.ruleForHost")}
                          icon="plus"
                          variant="primary"
                          size="sm"
                          onPress={() => {
                            const h = hostDisplayName(conn());
                            selectedConnId.set(null);
                            openQuickRuleModal({
                              ruleType: "DOMAIN-SUFFIX",
                              payload: h,
                            });
                          }}
                        />
                      </View>
                      <View class="flex-1">
                        <ActionButton
                          fullWidth
                          label={t("contextMenu.copyHost")}
                          size="sm"
                          onPress={() => {
                            const h = hostDisplayName(conn());
                            void Clipboard.writeText(h);
                            showToast(t("contextMenu.copied", { value: h }), "info");
                          }}
                        />
                      </View>
                    </View>
                    <If when={conn().status === "active"}>
                      <ActionButton
                        fullWidth
                        label={t("connections.closeOne")}
                        variant="danger"
                        size="sm"
                        onPress={() => {
                          const id = conn().id;
                          selectedConnId.set(null);
                          void handleCloseOne(id);
                        }}
                      />
                    </If>
                  </View>
                </View>
              )}
            </If>
          </BottomSheet>
        </View>
      }
    >
      <View class="flex-1 min-h-0 flex-row border-t border-border">
      <If when={platform.desktop}>
        <View class="w-[232px] border-r border-border bg-card/45 flex-col">
          <View class="h-12 px-2.5 justify-center border-b border-border">
            <If
              when={supportsProcessRouting}
              else={
                <Text class="px-1.5 text-xs font-semibold text-muted-foreground">
                  {t("connections.facetHosts")}
                </Text>
              }
            >
              <SegmentedControl<GroupMode>
                compact
                fullWidth
                options={[
                  { value: "process", label: t("connections.byProcess") },
                  { value: "host", label: t("connections.byHost") },
                ]}
                value={groupMode}
                onChange={(m) => {
                  groupMode.set(m);
                  selectedGroupKey.set(null);
                }}
              />
            </If>
          </View>

          <Scroll class="flex-1" contentClass="p-2 gap-0.5">
            <Text class="px-2.5 pt-1 pb-1 text-[11px] font-semibold text-muted-foreground">
              {groupMode() === "process"
                ? t("connections.facetProcesses")
                : t("connections.facetHosts")}
            </Text>

            <Button
              selected={selectedGroupKey() === null}
              onPress={() => selectedGroupKey.set(null)}
              class={`h-8 flex-row items-center justify-between rounded-(--radius) px-2.5 transition-colors duration-150 ${
                selectedGroupKey() === null ? "bg-primary" : "hover:bg-accent"
              }`}
            >
              <Text
                class={`text-xs ${
                  selectedGroupKey() === null
                    ? "font-semibold text-primary-foreground"
                    : "font-medium text-foreground"
                }`}
              >
                {t("common.all")}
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
                const buildSidebarMenu = (): ContextMenuEntry[] => {
                  const name = facet().name;
                  if (groupMode() === "process") {
                    return [
                      {
                        type: "item",
                        id: "rule-proc",
                        label: t("contextMenu.addRuleProcess"),
                        icon: "plus",
                        onSelect: () =>
                          openQuickRuleModal({ ruleType: "PROCESS-NAME", payload: name }),
                      },
                      { type: "separator", id: "sep-1" },
                      {
                        type: "item",
                        id: "direct-proc",
                        label: t("contextMenu.quickDirect"),
                        onSelect: () =>
                          openQuickRuleModal({
                            ruleType: "PROCESS-NAME",
                            payload: name,
                            target: "DIRECT",
                          }),
                      },
                      {
                        type: "item",
                        id: "reject-proc",
                        label: t("contextMenu.quickReject"),
                        onSelect: () =>
                          openQuickRuleModal({
                            ruleType: "PROCESS-NAME",
                            payload: name,
                            target: "REJECT",
                          }),
                      },
                      { type: "separator", id: "sep-2" },
                      {
                        type: "item",
                        id: "copy-proc",
                        label: t("contextMenu.copyProcess"),
                        onSelect: () => {
                          void Clipboard.writeText(name);
                          showToast(t("contextMenu.copied", { value: name }), "info");
                        },
                      },
                    ];
                  }
                  return [
                    {
                      type: "item",
                      id: "rule-suffix",
                      label: t("contextMenu.addRuleDomainSuffix"),
                      icon: "plus",
                      onSelect: () =>
                        openQuickRuleModal({ ruleType: "DOMAIN-SUFFIX", payload: name }),
                    },
                    {
                      type: "item",
                      id: "rule-exact",
                      label: t("contextMenu.addRuleDomain"),
                      icon: "plus",
                      onSelect: () =>
                        openQuickRuleModal({ ruleType: "DOMAIN", payload: name }),
                    },
                    { type: "separator", id: "sep-1" },
                    {
                      type: "item",
                      id: "direct-host",
                      label: t("contextMenu.quickDirect"),
                      onSelect: () =>
                        openQuickRuleModal({
                          ruleType: "DOMAIN-SUFFIX",
                          payload: name,
                          target: "DIRECT",
                        }),
                    },
                    {
                      type: "item",
                      id: "reject-host",
                      label: t("contextMenu.quickReject"),
                      onSelect: () =>
                        openQuickRuleModal({
                          ruleType: "DOMAIN-SUFFIX",
                          payload: name,
                          target: "REJECT",
                        }),
                    },
                    { type: "separator", id: "sep-2" },
                    {
                      type: "item",
                      id: "copy-host",
                      label: t("contextMenu.copyHost"),
                      onSelect: () => {
                        void Clipboard.writeText(name);
                        showToast(t("contextMenu.copied", { value: name }), "info");
                      },
                    },
                  ];
                };
                return (
                  <RowContextMenu
                    items={buildSidebarMenu}
                    trigger={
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
                        isSel() ? "text-primary-foreground/90" : "text-muted-foreground"
                      }`}
                    >
                      {String(facet().total)}
                    </Text>
                  </Button>
                    }
                  />
                );
              }}
            </Each>
          </Scroll>

          <View class="h-[58px] px-4 justify-center border-t border-border gap-1.5">
            <Text class="text-[11px] text-muted-foreground tabular-nums">
              {t("connections.totalDown", { bytes: formatBytes(connectionsTotals().down) })}
            </Text>
            <Text class="text-[11px] text-muted-foreground tabular-nums">
              {t("connections.totalUp", { bytes: formatBytes(connectionsTotals().up) })}
            </Text>
          </View>
        </View>
      </If>

      <View class="flex-1 min-w-0 min-h-0">
        <View class="min-h-12 py-2 px-4 flex-row items-center justify-between flex-wrap gap-2.5 border-b border-border">
          <SegmentedControl<StatusFilter>
            compact
            options={[
              { value: "all", label: t("common.all") },
              { value: "active", label: t("connections.filterActive", { count: activeCount() }) },
              { value: "closed", label: t("connections.filterClosed", { count: closedCount() }) },
            ]}
            value={statusFilter}
            onChange={(v) => statusFilter.set(v)}
          />

          <View class="flex-row items-center gap-2 flex-1 justify-end flex-wrap">
            <If when={!platform.desktop}>
              <SelectField<string>
                compact
                options={[
                  { value: "__ALL__", label: t("connections.allHosts") },
                  ...groupFacets()
                    .slice(0, 30)
                    .map((f) => ({ value: f.name, label: `${f.name} (${f.total})` })),
                ]}
                value={() => selectedGroupKey() ?? "__ALL__"}
                onChange={(v) => selectedGroupKey.set(v === "__ALL__" ? null : v)}
                accessibilityLabel={t("connections.facetHosts")}
                widthClass="w-36"
              />
            </If>
            <TextField
              search
              value={query()}
              onChange={(v) => query.set(v)}
              placeholder={
                supportsProcessRouting
                  ? t("connections.searchPlaceholder")
                  : t("connections.searchPlaceholderHostOnly")
              }
              class="flex-1 min-w-[140px] max-w-[260px]"
            />
            <ActionButton
              label={connectionsPaused() ? t("connections.resume") : t("connections.pause")}
              icon={connectionsPaused() ? "play" : "stop"}
              size="sm"
              onPress={() => connectionsPaused.update((v) => !v)}
            />
            <If when={closedCount() > 0}>
              <ActionButton
                label={t("connections.clearHistory")}
                size="sm"
                onPress={() => void handleClearClosed()}
              />
            </If>
            <ActionButton
              label={t("connections.closeAll")}
              variant="danger"
              size="sm"
              onPress={() => void handleCloseAll()}
            />
          </View>
        </View>

        <View class="flex-1 min-h-0">
          <DataTable<TableRow>
            columns={tableColumns()}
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
            onContextMenu={({ row, x, y }) => {
              if (row == null) return;
              const conn = filteredConnections()[row];
              if (!conn) return;
              selectedConnId.set(conn.id);
              const host = hostDisplayName(conn);
              const proc = conn.metadata.process ? processDisplayName(conn) : "";
              const menuItems: ContextMenuEntry[] = [
                {
                  type: "item",
                  id: "rule-host-suffix",
                  label: t("contextMenu.addRuleDomainSuffix"),
                  icon: "plus",
                  onSelect: () =>
                    openQuickRuleModal({ ruleType: "DOMAIN-SUFFIX", payload: host }),
                },
                {
                  type: "item",
                  id: "rule-host-exact",
                  label: t("contextMenu.addRuleDomain"),
                  icon: "plus",
                  onSelect: () =>
                    openQuickRuleModal({ ruleType: "DOMAIN", payload: host }),
                },
              ];
              if (supportsProcessRouting && proc) {
                menuItems.push({
                  type: "item",
                  id: "rule-proc",
                  label: t("contextMenu.addRuleProcess"),
                  icon: "plus",
                  onSelect: () =>
                    openQuickRuleModal({ ruleType: "PROCESS-NAME", payload: proc }),
                });
              }
              menuItems.push(
                { type: "separator", id: "sep-quick" },
                {
                  type: "item",
                  id: "quick-direct",
                  label: t("contextMenu.quickDirect"),
                  onSelect: () =>
                    openQuickRuleModal({
                      ruleType: "DOMAIN-SUFFIX",
                      payload: host,
                      target: "DIRECT",
                    }),
                },
                {
                  type: "item",
                  id: "quick-reject",
                  label: t("contextMenu.quickReject"),
                  onSelect: () =>
                    openQuickRuleModal({
                      ruleType: "DOMAIN-SUFFIX",
                      payload: host,
                      target: "REJECT",
                    }),
                },
                { type: "separator", id: "sep-copy" },
                {
                  type: "item",
                  id: "copy-host",
                  label: t("contextMenu.copyHost"),
                  onSelect: () => {
                    void Clipboard.writeText(host);
                    showToast(t("contextMenu.copied", { value: host }), "info");
                  },
                },
              );
              if (conn.status === "active") {
                menuItems.push(
                  { type: "separator", id: "sep-close" },
                  {
                    type: "item",
                    id: "close-conn",
                    label: t("connections.closeOne"),
                    destructive: true,
                    onSelect: () => void handleCloseOne(conn.id),
                  },
                );
              }
              openTableContextMenu(x, y, menuItems);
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
              header: "bg-card/60 border-b border-border",
              headerCell: "px-2.5 text-[11px] font-semibold text-muted-foreground",
              row: "border-b border-border/50",
              rowOdd: "bg-card/40",
              rowHover: "bg-accent/70",
              rowSelected: "bg-primary text-primary-foreground",
              cell: "px-2.5 text-xs tabular-nums",
              empty: "flex-1 items-center justify-center p-8",
            }}
            empty={
              <EmptyState
                icon="activity"
                title={t("connections.emptyTitle")}
                description={
                  supportsProcessRouting
                    ? t("connections.emptyDesc")
                    : t("connections.emptyDescHostOnly")
                }
              />
            }
            class="flex-1"
          />
        </View>

        <If when={selectedConn()}>
          {(conn) => (
            <View
              class={`border-t border-border bg-card ${platform.desktop ? "px-5" : "px-4"} py-3.5 gap-3`}
            >
              <View class="flex-row items-center justify-between gap-3 flex-wrap">
                <View class="flex-row items-center gap-2.5 flex-1 min-w-[200px]">
                  <View class="size-8 rounded-(--radius) bg-surface-elevated border border-border items-center justify-center">
                    <Icon name="activity" size={15} tone="primary" />
                  </View>
                  <View class="flex-1 min-w-0 gap-0.5">
                    <View class="flex-row items-center gap-2">
                      <Text class="line-clamp-1 text-[14px] font-semibold text-foreground">
                        {supportsProcessRouting ? processDisplayName(conn()) : hostDisplayName(conn())}
                      </Text>
                      <StatusPill
                        label={conn().status === "active" ? t("status.active") : t("status.closed")}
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
                      {supportsProcessRouting
                        ? `${hostDisplayName(conn())}:${conn().metadata.destinationPort || "-"}`
                        : `${conn().metadata.destinationIP || "-"}:${conn().metadata.destinationPort || "-"} · ${(conn().metadata.network || "TCP").toUpperCase()}`}
                    </Text>
                  </View>
                </View>

                <View class="flex-row items-center gap-2 flex-wrap">
                  <ActionButton
                    label={t("customRules.ruleForHost")}
                    icon="plus"
                    size="sm"
                    onPress={() =>
                      openQuickRuleModal({
                        ruleType: "DOMAIN-SUFFIX",
                        payload: hostDisplayName(conn()),
                      })
                    }
                  />
                  <If when={!platform.desktop}>
                    <ActionButton
                      label={t("contextMenu.copyHost")}
                      size="sm"
                      onPress={() => {
                        const h = hostDisplayName(conn());
                        void Clipboard.writeText(h);
                        showToast(t("contextMenu.copied", { value: h }), "info");
                      }}
                    />
                  </If>
                  <If when={supportsProcessRouting && Boolean(conn().metadata.process)}>
                    <ActionButton
                      label={t("customRules.ruleForProcess")}
                      icon="plus"
                      size="sm"
                      onPress={() =>
                        openQuickRuleModal({
                          ruleType: "PROCESS-NAME",
                          payload: processDisplayName(conn()),
                        })
                      }
                    />
                  </If>
                  <If when={conn().status === "active"}>
                    <ActionButton
                      label={t("connections.closeOne")}
                      variant="danger"
                      size="sm"
                      onPress={() => void handleCloseOne(conn().id)}
                    />
                  </If>
                  <ActionButton
                    label={t("connections.hideInspector")}
                    variant="ghost"
                    size="sm"
                    onPress={() => selectedConnId.set(null)}
                  />
                </View>
              </View>

              <Scroll
                style={{ maxHeight: platform.desktop ? 220 : 170 }}
                contentClass="flex-row flex-wrap gap-2.5"
              >
                <InspectorBox title={t("connections.boxInfo")}>
                  <DetailRow
                    label={t("connections.inboundType")}
                    value={(conn().metadata.type || "TUN").toUpperCase()}
                  />
                  <DetailRow
                    label={t("connections.networkProto")}
                    value={(conn().metadata.network || "TCP").toUpperCase()}
                  />
                  <DetailRow label={t("connections.startTime")} value={formatClock(conn().start)} />
                </InspectorBox>

                <InspectorBox title={t("connections.boxTraffic")}>
                  <DetailRow
                    label={t("connections.liveSpeed")}
                    value={`↑ ${formatSpeed(conn().uploadSpeed)} · ↓ ${formatSpeed(conn().downloadSpeed)}`}
                  />
                  <DetailRow
                    label={t("connections.peakSpeed")}
                    value={`↑ ${formatSpeed(conn().maxUploadSpeed)} · ↓ ${formatSpeed(conn().maxDownloadSpeed)}`}
                  />
                  <DetailRow
                    label={t("connections.totalTraffic")}
                    value={`↑ ${formatBytes(conn().upload)} · ↓ ${formatBytes(conn().download)}`}
                  />
                </InspectorBox>

                <InspectorBox title={t("connections.boxRouting")}>
                  <DetailRow
                    label={t("connections.matchedRule")}
                    value={
                      conn().rulePayload
                        ? `${conn().rule} (${conn().rulePayload})`
                        : conn().rule || "MATCH"
                    }
                  />
                  <DetailRow
                    label={t("connections.proxyChain")}
                    value={[...conn().chains].reverse().join(" → ") || "DIRECT"}
                  />
                  <DetailRow
                    label={t("connections.dnsMode")}
                    value={conn().metadata.dnsMode || "-"}
                  />
                </InspectorBox>

                <InspectorBox title={t("connections.boxAddress")}>
                  <DetailRow
                    label={t("connections.sourceAddr")}
                    value={`${conn().metadata.sourceIP || "-"}:${conn().metadata.sourcePort || "-"}`}
                  />
                  <DetailRow
                    label={t("connections.destIp")}
                    value={`${conn().metadata.destinationIP || "-"}:${conn().metadata.destinationPort || "-"}`}
                  />
                  <If when={supportsProcessRouting}>
                    <DetailRow
                      label={t("connections.processPath")}
                      value={conn().metadata.processPath || processDisplayName(conn())}
                    />
                  </If>
                </InspectorBox>
              </Scroll>
            </View>
          )}
        </If>
      </View>
    </View>
    </If>
  );
}

function InspectorBox(props: { title: string; children: any }) {
  return (
    <View
      class={`${
        platform.desktop ? "flex-1 min-w-[200px]" : ""
      } rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1`}
    >
      <Text class="text-[11px] font-semibold uppercase text-muted-foreground pb-0.5">
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}