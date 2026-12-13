import { Clipboard, computed, effect, List, platform, safeAreaInsets, signal, Text, View } from "nsh";
import { Button, DataTable } from "nsh/base";
import type { DataTableColumn, DataTableSort } from "nsh/base";
import { t } from "nsh/i18n";
import { api, formatBytes } from "../api/native";
import { openQuickRuleModal, showToast, supportsProcessRouting } from "../store/appStore";
import type { TrafficRankItem, TrafficStatsReport } from "../types";
import {
  ActionButton,
  BottomSheet,
  Card,
  DetailRow,
  EmptyState,
  MetricTile,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  openTableContextMenu,
  SegmentedControl,
  StatusPill,
  TextField,
  triggerSelectionHaptic,
} from "../ui";
import type { ContextMenuEntry } from "../ui";

type RangeOption = "1" | "3" | "7";
type GroupBy = "host" | "process";
type SortKey = "total" | "download" | "upload" | "connections" | "name";

interface TrafficTableRow {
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

export function TrafficScreen() {
  const insets = safeAreaInsets();
  const range = signal<RangeOption>("1");
  const groupBy = signal<GroupBy>("host");
  const query = signal("");
  const sort = signal<DataTableSort | null>({ key: "total", direction: "descending" });
  const report = signal<TrafficStatsReport>(EMPTY_REPORT);
  const selectedName = signal<string | null>(null);
  const loading = signal(false);
  const isHostMode = () => !supportsProcessRouting || groupBy() === "host";

  const fetchStats = async () => {
    loading.set(true);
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
      report.set(res);
    } catch {
      // ignore transient error
    } finally {
      loading.set(false);
    }
  };

  effect(() => {
    range();
    groupBy();
    query();
    sort();
    void fetchStats();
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
    await api.clearTrafficStats();
    selectedName.set(null);
    await fetchStats();
    showToast(t("traffic.statsCleared"), "info");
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

  return (
    <If
      when={platform.desktop}
      else={
        <View class="flex-1 min-h-0 border-t border-border">
          <View class="px-4 py-2.5 gap-2.5 border-b border-border">
            <SegmentedControl<RangeOption>
              compact
              fullWidth
              options={[
                { value: "1", label: t("traffic.range1d") },
                { value: "3", label: t("traffic.range3d") },
                { value: "7", label: t("traffic.range7d") },
              ]}
              value={range}
              onChange={(v) => {
                selectedName.set(null);
                range.set(v);
              }}
            />

            <View class="flex-row items-center gap-2">
              <TextField
                search
                returnKeyType="search"
                value={query()}
                onChange={(v) => query.set(v)}
                placeholder={
                  supportsProcessRouting
                    ? t("traffic.searchPlaceholder")
                    : t("traffic.searchPlaceholderHostOnly")
                }
                class="flex-1 min-w-0"
              />
              <ActionButton
                label={t("traffic.clearStats")}
                variant="danger"
                size="sm"
                onPress={() => void handleClear()}
              />
            </View>
          </View>

          <View class="px-4 py-2.5 border-b border-border bg-card/35">
            <View class="flex-row gap-2">
              <View class="flex-1 min-w-0 rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
                <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                  {t("traffic.summaryTotal")}
                </Text>
                <Text class="line-clamp-1 text-sm font-bold text-foreground tabular-nums">
                  {formatBytes(report().totalBytes)}
                </Text>
                <Text class="line-clamp-1 text-[10px] text-muted-foreground tabular-nums">
                  {t("traffic.summaryConnections", { count: report().totalConnections })}
                </Text>
              </View>

              <View class="flex-1 min-w-0 rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
                <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                  {t("traffic.summaryDownload")}
                </Text>
                <Text class="line-clamp-1 text-sm font-bold text-primary tabular-nums">
                  {formatBytes(report().totalDownload)}
                </Text>
              </View>

              <View class="flex-1 min-w-0 rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
                <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                  {t("traffic.summaryUpload")}
                </Text>
                <Text class="line-clamp-1 text-sm font-bold text-success tabular-nums">
                  {formatBytes(report().totalUpload)}
                </Text>
              </View>
            </View>
          </View>

          <List<TrafficRankItem>
            each={report().items}
            keyExtractor={(item) => item.name}
            estimatedItemSize={76}
            keyboardDismissMode="on-drag"
            refreshing={loading()}
            onRefresh={() => void fetchStats()}
            class="flex-1 min-h-0"
            contentClass="px-4 pt-3 gap-2.5"
            contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
            scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
            empty={
              <View class="pt-4">
                <EmptyState
                  icon="barChart"
                  title={t("traffic.emptyTitle")}
                  description={
                    supportsProcessRouting
                      ? t("traffic.emptyDesc")
                      : t("traffic.emptyDescHostOnly")
                  }
                />
              </View>
            }
          >
            {(item, idx) => (
              <Button
                selected={selectedName() === item().name}
                onPress={() => {
                  triggerSelectionHaptic();
                  selectedName.set(item().name);
                }}
                class={`rounded-(--radius-card) border p-3.5 gap-1.5 active:bg-accent transition-colors duration-150 ${
                  selectedName() === item().name
                    ? "border-primary bg-primary/8"
                    : "border-border bg-card"
                }`}
              >
                <View class="flex-row items-center justify-between gap-2">
                  <View class="flex-1 min-w-0 flex-row items-center gap-2">
                    <Text class="text-xs font-semibold text-muted-foreground tabular-nums">
                      #{idx() + 1}
                    </Text>
                    <Text class="flex-1 min-w-0 line-clamp-1 text-[14px] font-semibold text-foreground">
                      {item().name}
                    </Text>
                  </View>
                  <Text class="text-[13px] font-bold text-foreground tabular-nums">
                    {formatBytes(item().total)}
                  </Text>
                </View>

                <View class="flex-row items-center justify-between gap-2">
                  <Text class="text-xs text-muted-foreground tabular-nums">
                    ↓ {formatBytes(item().download)} · ↑ {formatBytes(item().upload)} ·{" "}
                    {t("traffic.summaryConnections", { count: item().connections })}
                  </Text>
                  <Text class="text-xs font-medium text-primary tabular-nums">
                    {item().sharePct.toFixed(1)}%
                  </Text>
                </View>

                <View class="h-1 w-full rounded-full bg-muted overflow-hidden">
                  <View
                    class="h-full rounded-full bg-primary"
                    style={{
                      width: `${Math.min(100, Math.max(2, Math.round(item().sharePct)))}%`,
                    }}
                  />
                </View>
              </Button>
            )}
          </List>

          <BottomSheet
            open={selectedItem() !== null}
            onClose={() => selectedName.set(null)}
            accessibilityLabel={selectedItem()?.name ?? t("nav.traffic")}
          >
            <If when={selectedItem()}>
              {(item) => (
                <View class="gap-3">
                  <View class="flex-row items-center justify-between gap-2">
                    <Text class="flex-1 min-w-0 line-clamp-1 text-[15px] font-semibold text-foreground">
                      {item().name}
                    </Text>
                    <StatusPill label={`${item().sharePct.toFixed(1)}%`} tone="primary" />
                  </View>

                  <Card class="p-3">
                    <DetailRow label={t("traffic.colTotal")} value={formatBytes(item().total)} />
                    <DetailRow label={t("traffic.colDownload")} value={formatBytes(item().download)} />
                    <DetailRow label={t("traffic.colUpload")} value={formatBytes(item().upload)} />
                    <DetailRow label={t("traffic.colConnections")} value={String(item().connections)} />
                  </Card>

                  <View class="gap-2">
                    <View class="flex-row items-center gap-2">
                      <View class="flex-1">
                        <ActionButton
                          fullWidth
                          label={t("customRules.addRuleFromTraffic")}
                          icon="plus"
                          variant="primary"
                          size="sm"
                          onPress={() => {
                            const name = item().name;
                            selectedName.set(null);
                            openQuickRuleModal({
                              ruleType: isHostMode() ? "DOMAIN-SUFFIX" : "PROCESS-NAME",
                              payload: name,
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
                            void Clipboard.writeText(item().name);
                            showToast(t("contextMenu.copied", { value: item().name }), "info");
                          }}
                        />
                      </View>
                    </View>
                    <View class="flex-row items-center gap-2">
                      <View class="flex-1">
                        <ActionButton
                          fullWidth
                          label={t("traffic.copyRuleDirect")}
                          size="sm"
                          onPress={() => void copyRuleSnippet("DIRECT")}
                        />
                      </View>
                      <View class="flex-1">
                        <ActionButton
                          fullWidth
                          label={t("traffic.copyRuleReject")}
                          variant="danger"
                          size="sm"
                          onPress={() => void copyRuleSnippet("REJECT")}
                        />
                      </View>
                    </View>
                  </View>
                </View>
              )}
            </If>
          </BottomSheet>
        </View>
      }
    >
      <View class="flex-1 min-h-0 border-t border-border">
      {/* Filter Bar */}
      <View
        class={`min-h-12 py-2 flex-row items-center justify-between flex-wrap gap-2.5 border-b border-border ${
          platform.desktop ? "px-6" : "px-4"
        }`}
      >
        <View class="flex-row items-center gap-2.5 flex-wrap">
          <SegmentedControl<RangeOption>
            compact
            options={[
              { value: "1", label: t("traffic.range1d") },
              { value: "3", label: t("traffic.range3d") },
              { value: "7", label: t("traffic.range7d") },
            ]}
            value={range}
            onChange={(v) => {
              selectedName.set(null);
              range.set(v);
            }}
          />

          <If when={supportsProcessRouting}>
            <SegmentedControl<GroupBy>
              compact
              options={[
                { value: "host", label: t("traffic.byHost") },
                { value: "process", label: t("traffic.byProcess") },
              ]}
              value={groupBy}
              onChange={(v) => {
                selectedName.set(null);
                groupBy.set(v);
              }}
            />
          </If>
        </View>

        <View class="flex-row items-center gap-2 flex-1 justify-end">
          <TextField
            search
            value={query()}
            onChange={(v) => query.set(v)}
            placeholder={
              supportsProcessRouting
                ? t("traffic.searchPlaceholder")
                : t("traffic.searchPlaceholderHostOnly")
            }
            class="flex-1 min-w-[140px] max-w-[220px]"
          />
          <ActionButton
            label={t("common.refresh")}
            icon="refresh"
            size="sm"
            busy={loading()}
            onPress={() => void fetchStats()}
          />
          <ActionButton
            label={t("traffic.clearStats")}
            variant="danger"
            size="sm"
            onPress={() => void handleClear()}
          />
        </View>
      </View>

      {/* Summary Metric Strip */}
      <View
        class={`${platform.desktop ? "px-6" : "px-4"} py-3 flex-row flex-wrap gap-3 border-b border-border bg-card/35`}
      >
        <MetricTile
          label={t("traffic.summaryTotal")}
          value={formatBytes(report().totalBytes)}
          sub={t("traffic.summaryConnections", { count: report().totalConnections })}
          icon="barChart"
        />
        <MetricTile
          label={t("traffic.summaryDownload")}
          value={formatBytes(report().totalDownload)}
          icon="arrowDown"
        />
        <MetricTile
          label={t("traffic.summaryUpload")}
          value={formatBytes(report().totalUpload)}
          icon="arrowUp"
        />
      </View>

      {/* Sortable Ranking DataTable */}
      <View class="flex-1 min-h-0">
        <DataTable<TrafficTableRow>
          columns={columns()}
          data={rows()}
          stripe
          resizableColumns
          rowSelectable
          columnSelectable={false}
          rowHeight={30}
          headerHeight={32}
          fontSize={12}
          sort={sort()}
          selection={selectedRowIndex() >= 0 ? { row: selectedRowIndex() } : null}
          onSortChange={({ sort: next }) => sort.set(next)}
          onRowPress={({ row }) => {
            const item = report().items[row];
            if (item) selectedName.set(item.name);
          }}
          onContextMenu={({ row, x, y }) => {
            if (row == null) return;
            const item = report().items[row];
            if (!item) return;
            selectedName.set(item.name);
            const isHost = isHostMode();
            const menuItems: ContextMenuEntry[] = isHost
              ? [
                  {
                    type: "item",
                    id: "rule-host-suffix",
                    label: t("contextMenu.addRuleDomainSuffix"),
                    icon: "plus",
                    onSelect: () =>
                      openQuickRuleModal({ ruleType: "DOMAIN-SUFFIX", payload: item.name }),
                  },
                  {
                    type: "item",
                    id: "rule-host-exact",
                    label: t("contextMenu.addRuleDomain"),
                    icon: "plus",
                    onSelect: () =>
                      openQuickRuleModal({ ruleType: "DOMAIN", payload: item.name }),
                  },
                  { type: "separator", id: "sep-quick" },
                  {
                    type: "item",
                    id: "quick-direct",
                    label: t("contextMenu.quickDirect"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "DOMAIN-SUFFIX",
                        payload: item.name,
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
                        payload: item.name,
                        target: "REJECT",
                      }),
                  },
                  { type: "separator", id: "sep-copy" },
                  {
                    type: "item",
                    id: "copy-host",
                    label: t("contextMenu.copyHost"),
                    onSelect: () => {
                      void Clipboard.writeText(item.name);
                      showToast(t("contextMenu.copied", { value: item.name }), "info");
                    },
                  },
                ]
              : [
                  {
                    type: "item",
                    id: "rule-proc",
                    label: t("contextMenu.addRuleProcess"),
                    icon: "plus",
                    onSelect: () =>
                      openQuickRuleModal({ ruleType: "PROCESS-NAME", payload: item.name }),
                  },
                  { type: "separator", id: "sep-quick" },
                  {
                    type: "item",
                    id: "quick-direct",
                    label: t("contextMenu.quickDirect"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "PROCESS-NAME",
                        payload: item.name,
                        target: "DIRECT",
                      }),
                  },
                  {
                    type: "item",
                    id: "quick-reject",
                    label: t("contextMenu.quickReject"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "PROCESS-NAME",
                        payload: item.name,
                        target: "REJECT",
                      }),
                  },
                  { type: "separator", id: "sep-copy" },
                  {
                    type: "item",
                    id: "copy-proc",
                    label: t("contextMenu.copyProcess"),
                    onSelect: () => {
                      void Clipboard.writeText(item.name);
                      showToast(t("contextMenu.copied", { value: item.name }), "info");
                    },
                  },
                ];
            openTableContextMenu(x, y, menuItems);
          }}
          onSelectionChange={({ selection }) => {
            if (selection && typeof selection.row === "number") {
              const item = report().items[selection.row];
              if (item) selectedName.set(item.name);
            } else {
              selectedName.set(null);
            }
          }}
          classes={{
            root: "flex-1 bg-background",
            header: "bg-card/60 border-b border-border",
            headerCell: "px-3 text-[11px] font-semibold text-muted-foreground",
            row: "border-b border-border/50",
            rowOdd: "bg-card/40",
            rowHover: "bg-accent/70",
            rowSelected: "bg-primary text-primary-foreground",
            cell: "px-3 text-xs tabular-nums",
            empty: "flex-1 items-center justify-center p-8",
          }}
          empty={
            <EmptyState
              icon="barChart"
              title={t("traffic.emptyTitle")}
              description={
                supportsProcessRouting
                  ? t("traffic.emptyDesc")
                  : t("traffic.emptyDescHostOnly")
              }
            />
          }
          class="flex-1"
        />
      </View>

      {/* Quick Rule-Helper Action Bar when a Host / Process row is selected */}
      <If when={selectedItem()}>
        {(item) => (
          <View
            class={`border-t border-border bg-card ${platform.desktop ? "px-6" : "px-4"} py-3 flex-row items-center justify-between gap-3 flex-wrap`}
          >
            <View class="gap-0.5 flex-1 min-w-[200px]">
              <Text class="text-[13px] font-semibold text-foreground">{item().name}</Text>
              <Text class="text-xs text-muted-foreground tabular-nums">
                {t("traffic.colTotal")} {formatBytes(item().total)} ({item().sharePct.toFixed(1)}%) · ↓ {formatBytes(item().download)} · ↑ {formatBytes(item().upload)} · {t("traffic.summaryConnections", { count: item().connections })}
              </Text>
            </View>
            <View class="flex-row items-center gap-2 flex-wrap">
              <ActionButton
                label={t("customRules.addRuleFromTraffic")}
                icon="plus"
                variant="primary"
                size="sm"
                onPress={() =>
                  openQuickRuleModal({
                    ruleType: isHostMode() ? "DOMAIN-SUFFIX" : "PROCESS-NAME",
                    payload: item().name,
                  })
                }
              />
              <If when={!platform.desktop && isHostMode()}>
                <ActionButton
                  label={t("contextMenu.copyHost")}
                  size="sm"
                  onPress={() => {
                    void Clipboard.writeText(item().name);
                    showToast(t("contextMenu.copied", { value: item().name }), "info");
                  }}
                />
              </If>
              <ActionButton
                label={t("traffic.copyRuleDirect")}
                size="sm"
                onPress={() => void copyRuleSnippet("DIRECT")}
              />
              <ActionButton
                label={t("traffic.copyRuleReject")}
                variant="danger"
                size="sm"
                onPress={() => void copyRuleSnippet("REJECT")}
              />
            </View>
          </View>
        )}
      </If>
    </View>
    </If>
  );
}