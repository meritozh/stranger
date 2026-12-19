import { Clipboard, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes, formatSpeed } from "../../api/native";
import {
  createConnectionsController,
  formatRuleSummary,
  hostDisplayName,
  processDisplayName,
  type StatusFilter,
} from "../../features/connections";
import {
  buildTrafficRuleForItem,
  createTrafficController,
  formatItemRuleSummary,
  formatServiceTag,
  type GroupBy,
  type RangeOption,
  type SortKey,
} from "../../features/traffic";
import {
  alertKindLabel,
  applyTrafficRule,
  connectionsPaused,
  connectionsTotals,
  dismissTrafficAlert,
  ignoreTrafficAlertKey,
  showToast,
  supportsProcessRouting,
  telemetry,
  trafficSubTab,
} from "../../store/appStore";
import type {
  ConnectionItem,
  TrafficAlertItem,
  TrafficFilter,
  TrafficRankItem,
} from "../../types";
import {
  ActionButton,
  animateLayout,
  type ContextMenuEntry,
  Divider,
  EmptyState,
  Icon,
  RowContextMenu,
  SegmentedControl,
  SelectField,
  StatusPill,
  TextField,
} from "../../ui";

function isIpLiteral(value: string): boolean {
  const v = value.trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return true;
  return v.includes(":");
}

function buildDirectRuleForHost(host: string): string {
  const h = host.trim();
  if (isIpLiteral(h)) {
    const cidr = h.includes(":") ? `${h}/128` : `${h}/32`;
    return `IP-CIDR,${cidr},DIRECT,no-resolve`;
  }
  return `DOMAIN-SUFFIX,${h},DIRECT`;
}

function DesktopAlertsPanel(props: { alerts: () => TrafficAlertItem[] }) {
  return (
    <If when={props.alerts().length > 0}>
      <View class="px-6 py-3 gap-2 border-b border-border bg-warning/8">
        <View class="flex-row items-center justify-between gap-2">
          <View class="flex-row items-center gap-2">
            <Icon name="bolt" size={14} tone="warning" />
            <Text class="text-xs font-semibold text-foreground">
              {t("traffic.alertsTitle", { count: props.alerts().length })}
            </Text>
          </View>
          <ActionButton
            label={t("traffic.alertsClearAll")}
            size="sm"
            onPress={() => void dismissTrafficAlert({ all: true })}
          />
        </View>

        <View>
          <Each of={props.alerts().slice(0, 3)} key={(a) => a.id}>
            {(alert, idx) => (
              <View>
                <If when={idx() > 0}>
                  <Divider />
                </If>
                <View class="py-2 flex-row items-center justify-between gap-3 flex-wrap">
                  <View class="flex-1 min-w-[260px] gap-0.5">
                    <View class="flex-row items-center gap-2 flex-wrap">
                      <StatusPill
                        label={alertKindLabel(alert().kind)}
                        tone={alert().severity === "high" ? "destructive" : "warning"}
                      />
                      <Text class="text-[13px] font-semibold text-foreground">
                        {alert().titleTarget}
                      </Text>
                      <If when={alert().serviceCategory === "streaming"}>
                        <StatusPill label={t("traffic.tagStreaming")} tone="primary" />
                      </If>
                      <If when={alert().suspectedStreaming}>
                        <StatusPill label={t("traffic.tagSuspectedStreaming")} tone="neutral" />
                      </If>
                    </View>
                    <Text class="text-xs text-muted-foreground tabular-nums">
                      {t("traffic.alertWindowMeta", {
                        secs: alert().windowSecs,
                        bytes: formatBytes(alert().windowBytes),
                        speed: formatSpeed(alert().avgBps),
                        rule: alert().rule || "MATCH",
                        policy: alert().policy || "DIRECT",
                      })}
                    </Text>
                    <Text class="text-[11px] font-mono text-primary">
                      {alert().suggestedRule}
                    </Text>
                  </View>

                  <View class="flex-row items-center gap-1.5 flex-wrap">
                    <ActionButton
                      label={t("traffic.applyRuleSuggested")}
                      variant="primary"
                      size="sm"
                      onPress={() => void applyTrafficRule(alert().suggestedRule, alert().id)}
                    />
                    <ActionButton
                      label={t("traffic.alertIgnoreForever")}
                      size="sm"
                      onPress={() =>
                        void ignoreTrafficAlertKey(alert().entityKey, alert().titleTarget)
                      }
                    />
                    <ActionButton
                      label={t("traffic.alertDismiss")}
                      size="sm"
                      onPress={() => void dismissTrafficAlert({ id: alert().id })}
                    />
                  </View>
                </View>
              </View>
            )}
          </Each>
        </View>
      </View>
    </If>
  );
}

function RankingView() {
  const ctrl = createTrafficController({
    initialGroupBy: supportsProcessRouting ? "process" : "host",
    initialSort: { key: "proxy", direction: "descending" },
  });

  const busyRowKey = signal<string | null>(null);

  const proxyShareLabel = () => {
    const r = ctrl.report();
    if (r.totalBytes <= 0) return "0%";
    return `${((r.proxyBytes * 100) / r.totalBytes).toFixed(1)}%`;
  };

  const toggleSort = (key: SortKey) => {
    const cur = ctrl.sort();
    if (cur && cur.key === key) {
      ctrl.sort.set({
        key,
        direction: cur.direction === "descending" ? "ascending" : "descending",
      });
    } else {
      ctrl.sort.set({ key, direction: "descending" });
    }
  };

  const sortIndicator = (key: SortKey) => {
    const cur = ctrl.sort();
    if (!cur || cur.key !== key) return "";
    return cur.direction === "descending" ? " ↓" : " ↑";
  };

  const handleRowRule = async (item: TrafficRankItem, action: "DIRECT" | "REJECT") => {
    const busyId = `${item.name}:${action}`;
    if (busyRowKey()) return;
    busyRowKey.set(busyId);
    try {
      const rule = buildTrafficRuleForItem(item, ctrl.effectiveGroupBy(), action);
      await applyTrafficRule(rule);
    } finally {
      busyRowKey.set(null);
    }
  };

  const nameHeaderLabel = () => {
    const g = ctrl.effectiveGroupBy();
    if (g === "process") return t("traffic.colProcess");
    if (g === "service") return t("traffic.colService");
    return t("traffic.colHost");
  };

  return (
    <View class="flex-1 min-h-0">
      <View
        testID="traffic-toolbar"
        class="px-6 py-2.5 flex-row items-center flex-wrap gap-2 border-b border-border"
      >
        <SegmentedControl<RangeOption>
          compact
          options={[
            { value: "1", label: t("traffic.range1d") },
            { value: "3", label: t("traffic.range3d") },
            { value: "7", label: t("traffic.range7d") },
          ]}
          value={ctrl.range}
          onChange={(v) => ctrl.range.set(v)}
        />

        <SegmentedControl<GroupBy>
          compact
          options={
            supportsProcessRouting
              ? [
                  { value: "process", label: t("traffic.byProcess") },
                  { value: "host", label: t("traffic.byHost") },
                  { value: "service", label: t("traffic.byService") },
                ]
              : [
                  { value: "host", label: t("traffic.byHost") },
                  { value: "service", label: t("traffic.byService") },
                ]
          }
          value={ctrl.groupBy}
          onChange={(v) => ctrl.groupBy.set(v)}
        />

        <SelectField<TrafficFilter>
          compact
          options={[
            { value: "all", label: t("traffic.filterAll") },
            { value: "proxied", label: t("traffic.filterProxied") },
            { value: "streaming", label: t("traffic.filterStreaming") },
            { value: "match_proxy", label: t("traffic.filterMatchProxy") },
          ]}
          value={ctrl.filter}
          onChange={(v) => ctrl.filter.set(v)}
          widthClass="w-32"
        />

        <TextField
          search
          value={ctrl.query()}
          onChange={(v) => ctrl.query.set(v)}
          placeholder={
            supportsProcessRouting
              ? t("traffic.searchPlaceholder")
              : t("traffic.searchPlaceholderHostOnly")
          }
          class="flex-1 min-w-[160px]"
        />

        <ActionButton
          testID="traffic-clear-btn"
          label={t("traffic.clearStats")}
          variant="ghost"
          size="sm"
          onPress={() => void ctrl.handleClear()}
        />
      </View>

      <DesktopAlertsPanel alerts={ctrl.alerts} />

      <View class="px-6 py-2 border-b border-border bg-card/35 flex-row items-center justify-between gap-2">
        <Text class="text-xs text-muted-foreground tabular-nums">
          {t("traffic.summaryCompact", {
            proxy: formatBytes(ctrl.report().proxyBytes),
            share: proxyShareLabel(),
            streaming: formatBytes(ctrl.report().streamingBytes),
            total: formatBytes(ctrl.report().totalBytes),
            count: ctrl.report().totalConnections,
          })}
        </Text>
      </View>

      {/* Column Header */}
      <View class="px-6 h-8 flex-row items-center gap-3 border-b border-border bg-card/60">
        <Button
          onPress={() => toggleSort("name")}
          class="flex-1 min-w-0 flex-row items-center"
        >
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {nameHeaderLabel()}
            {sortIndicator("name")}
          </Text>
        </Button>
        <Button
          onPress={() => toggleSort("proxy")}
          class="w-32 flex-row items-center justify-end"
        >
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {t("traffic.colProxyTraffic")}
            {sortIndicator("proxy")}
          </Text>
        </Button>
        <Button
          onPress={() => toggleSort("total")}
          class="w-24 flex-row items-center justify-end"
        >
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {t("traffic.colTotal")}
            {sortIndicator("total")}
          </Text>
        </Button>
        <View class="w-40">
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {t("traffic.colRule")}
          </Text>
        </View>
        <View class="w-32 items-end">
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {t("traffic.colAction")}
          </Text>
        </View>
      </View>

      <Scroll class="flex-1" contentClass="pb-8">
        <If
          when={ctrl.report().items.length > 0}
          else={
            <View class="px-6 py-8">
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
          <View>
            <Each of={ctrl.report().items} key={(item) => item.name}>
              {(item, idx) => {
                const buildMenu = (): ContextMenuEntry[] => {
                  const cur = item();
                  const isProc = ctrl.isProcessMode();
                  return [
                    {
                      type: "item",
                      id: "copy-name",
                      label: isProc
                        ? t("contextMenu.copyProcess")
                        : t("contextMenu.copyHost"),
                      onSelect: () => {
                        void Clipboard.writeText(cur.name);
                        showToast(t("contextMenu.copied", { value: cur.name }), "info");
                      },
                    },
                    { type: "separator", id: "sep-rules" },
                    {
                      type: "item",
                      id: "copy-direct",
                      label: t("traffic.copyRuleDirect"),
                      onSelect: () => {
                        const rule = buildTrafficRuleForItem(
                          cur,
                          ctrl.effectiveGroupBy(),
                          "DIRECT",
                        );
                        void Clipboard.writeText(rule);
                        showToast(t("traffic.ruleCopied", { rule }), "success");
                      },
                    },
                    {
                      type: "item",
                      id: "copy-reject",
                      label: t("traffic.copyRuleReject"),
                      onSelect: () => {
                        const rule = buildTrafficRuleForItem(
                          cur,
                          ctrl.effectiveGroupBy(),
                          "REJECT",
                        );
                        void Clipboard.writeText(rule);
                        showToast(t("traffic.ruleCopied", { rule }), "success");
                      },
                    },
                  ];
                };

                return (
                  <RowContextMenu
                    items={buildMenu}
                    trigger={
                      <View
                        class={`px-6 min-h-[42px] py-2 flex-row items-center gap-3 border-b border-border/60 hover:bg-accent/50 transition-colors duration-150 ${
                          idx() % 2 === 1 ? "bg-card/30" : ""
                        }`}
                      >
                        <View class="flex-1 min-w-0 flex-row items-center gap-2">
                          <Text class="line-clamp-1 text-xs font-medium text-foreground">
                            {item().name}
                          </Text>
                          <If when={Boolean(formatServiceTag(item()))}>
                            <StatusPill label={formatServiceTag(item())} tone="primary" />
                          </If>
                        </View>

                        <View class="w-32 items-end">
                          <Text
                            class={`text-xs tabular-nums ${
                              item().proxyBytes > 0
                                ? "font-semibold text-primary"
                                : "text-muted-foreground"
                            }`}
                          >
                            {item().proxyBytes > 0
                              ? `${formatBytes(item().proxyBytes)} (${item().proxyPct.toFixed(0)}%)`
                              : "-"}
                          </Text>
                        </View>

                        <View class="w-24 items-end">
                          <Text class="text-xs text-muted-foreground tabular-nums">
                            {formatBytes(item().total)}
                          </Text>
                        </View>

                        <View class="w-40 min-w-0">
                          <Text class="line-clamp-1 text-xs text-muted-foreground">
                            {formatItemRuleSummary(item())}
                          </Text>
                        </View>

                        <View class="w-32 flex-row items-center justify-end gap-1.5">
                          <ActionButton
                            label={t("traffic.quickDirect")}
                            size="sm"
                            busy={busyRowKey() === `${item().name}:DIRECT`}
                            onPress={() => void handleRowRule(item(), "DIRECT")}
                          />
                          <ActionButton
                            label={t("traffic.quickReject")}
                            variant="ghost"
                            size="sm"
                            busy={busyRowKey() === `${item().name}:REJECT`}
                            onPress={() => void handleRowRule(item(), "REJECT")}
                          />
                        </View>
                      </View>
                    }
                  />
                );
              }}
            </Each>
          </View>
        </If>
      </Scroll>
    </View>
  );
}

function MinimalConnectionsView() {
  const ctrl = createConnectionsController({ initialStatusFilter: "active" });
  const busyConnId = signal<string | null>(null);

  const handleQuickDirectConn = async (conn: ConnectionItem) => {
    if (busyConnId()) return;
    busyConnId.set(conn.id);
    try {
      const host = hostDisplayName(conn);
      const rule =
        host && host !== "-"
          ? buildDirectRuleForHost(host)
          : `PROCESS-NAME,${processDisplayName(conn)},DIRECT`;
      await applyTrafficRule(rule);
    } finally {
      busyConnId.set(null);
    }
  };

  return (
    <View class="flex-1 min-h-0">
      <View
        testID="connections-toolbar"
        class="px-6 py-2.5 flex-row items-center flex-wrap gap-2 border-b border-border"
      >
        <SegmentedControl<StatusFilter>
          compact
          options={[
            {
              value: "active",
              label: t("connections.filterActive", { count: ctrl.activeCount() }),
            },
            { value: "all", label: t("common.all") },
          ]}
          value={ctrl.statusFilter}
          onChange={(v) => ctrl.statusFilter.set(v)}
        />

        <TextField
          search
          value={ctrl.query()}
          onChange={(v) => ctrl.query.set(v)}
          placeholder={
            supportsProcessRouting
              ? t("connections.searchPlaceholder")
              : t("connections.searchPlaceholderHostOnly")
          }
          class="flex-1 min-w-[160px]"
        />

        <View class="flex-row items-center gap-2 shrink-0">
          <ActionButton
            testID="connections-pause-btn"
            label={connectionsPaused() ? t("connections.resume") : t("connections.pause")}
            icon={connectionsPaused() ? "play" : "stop"}
            size="sm"
            onPress={() => connectionsPaused.update((v) => !v)}
          />
          <ActionButton
            testID="connections-close-all-btn"
            label={t("connections.closeAll")}
            variant="danger"
            size="sm"
            onPress={() => void ctrl.handleCloseAll()}
          />
        </View>
      </View>

      {/* Column Header */}
      <View class="px-6 h-8 flex-row items-center gap-3 border-b border-border bg-card/60">
        <View class="flex-1 min-w-0">
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {t("traffic.connColTarget")}
          </Text>
        </View>
        <View class="w-48">
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {t("traffic.connColRoute")}
          </Text>
        </View>
        <View class="w-36 items-end">
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {t("traffic.connColTraffic")}
          </Text>
        </View>
        <View class="w-32 items-end">
          <Text class="text-[11px] font-semibold text-muted-foreground">
            {t("traffic.colAction")}
          </Text>
        </View>
      </View>

      <Scroll class="flex-1" contentClass="pb-8">
        <If
          when={ctrl.filteredConnections().length > 0}
          else={
            <View class="px-6 py-8">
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
          <View>
            <Each of={ctrl.filteredConnections().slice(0, 150)} key={(c) => c.id}>
              {(conn, idx) => {
                const expanded = () => ctrl.selectedConnId() === conn().id;
                const buildMenu = (): ContextMenuEntry[] => {
                  const cur = conn();
                  const host = hostDisplayName(cur);
                  const entries: ContextMenuEntry[] = [
                    {
                      type: "item",
                      id: "copy-host",
                      label: t("contextMenu.copyHost"),
                      onSelect: () => {
                        void Clipboard.writeText(host);
                        showToast(t("contextMenu.copied", { value: host }), "info");
                      },
                    },
                  ];
                  if (supportsProcessRouting && cur.metadata.process) {
                    const proc = processDisplayName(cur);
                    entries.push({
                      type: "item",
                      id: "copy-proc",
                      label: t("contextMenu.copyProcess"),
                      onSelect: () => {
                        void Clipboard.writeText(proc);
                        showToast(t("contextMenu.copied", { value: proc }), "info");
                      },
                    });
                  }
                  if (cur.status === "active") {
                    entries.push(
                      { type: "separator", id: "sep-close" },
                      {
                        type: "item",
                        id: "close-one",
                        label: t("connections.closeOne"),
                        destructive: true,
                        onSelect: () => void ctrl.handleCloseOne(cur.id),
                      },
                    );
                  }
                  return entries;
                };

                return (
                  <View class="border-b border-border/60">
                    <RowContextMenu
                      items={buildMenu}
                      trigger={
                        <View
                          class={`px-6 py-2 flex-row items-center gap-3 hover:bg-accent/50 transition-colors duration-150 ${
                            expanded()
                              ? "bg-primary/8"
                              : idx() % 2 === 1
                                ? "bg-card/30"
                                : ""
                          }`}
                        >
                          <Button
                            onPress={() => {
                              animateLayout("ease");
                              ctrl.selectedConnId.set(expanded() ? null : conn().id);
                            }}
                            class="flex-1 min-w-0 gap-0.5 items-start"
                          >
                            <View class="flex-row items-center gap-1.5 w-full">
                              <Text class="line-clamp-1 text-xs font-semibold text-foreground">
                                {hostDisplayName(conn())}
                              </Text>
                              <If when={conn().status === "closed"}>
                                <StatusPill label={t("status.closed")} tone="neutral" />
                              </If>
                            </View>
                            <If when={supportsProcessRouting}>
                              <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                                {processDisplayName(conn())}
                              </Text>
                            </If>
                          </Button>

                          <View class="w-48 min-w-0">
                            <Text class="line-clamp-1 text-xs text-muted-foreground">
                              {formatRuleSummary(conn())}
                            </Text>
                          </View>

                          <View class="w-36 items-end gap-0.5">
                            <Text class="text-xs font-medium text-foreground tabular-nums">
                              ↓ {formatBytes(conn().download)} · ↑ {formatBytes(conn().upload)}
                            </Text>
                            <If when={conn().downloadSpeed > 0 || conn().uploadSpeed > 0}>
                              <Text class="text-[11px] text-primary tabular-nums">
                                ↓ {formatSpeed(conn().downloadSpeed)}
                              </Text>
                            </If>
                          </View>

                          <View class="w-32 flex-row items-center justify-end gap-1.5">
                            <ActionButton
                              label={t("traffic.quickDirect")}
                              size="sm"
                              busy={busyConnId() === conn().id}
                              onPress={() => void handleQuickDirectConn(conn())}
                            />
                            <If when={conn().status === "active"}>
                              <ActionButton
                                label={t("common.close")}
                                variant="ghost"
                                size="sm"
                                onPress={() => void ctrl.handleCloseOne(conn().id)}
                              />
                            </If>
                          </View>
                        </View>
                      }
                    />

                    <If when={expanded()}>
                      <View class="px-6 py-2.5 bg-card/55 border-t border-border/50 gap-1">
                        <Text class="text-[11px] text-muted-foreground">
                          {t("connections.proxyChain")}:{" "}
                          {[...conn().chains].reverse().join(" → ") || "DIRECT"}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground tabular-nums">
                          {t("connections.destIp")}:{" "}
                          {conn().metadata.destinationIP || "-"}:
                          {conn().metadata.destinationPort || "-"} ·{" "}
                          {(conn().metadata.network || "TCP").toUpperCase()}
                        </Text>
                        <If when={supportsProcessRouting && Boolean(conn().metadata.processPath)}>
                          <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                            {t("connections.processPath")}: {conn().metadata.processPath}
                          </Text>
                        </If>
                      </View>
                    </If>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </Scroll>
    </View>
  );
}

export function TrafficPage() {
  const connTabLabel = () => {
    const n = telemetry().activeConnections;
    return n > 0
      ? t("traffic.tabConnectionsCount", { count: n })
      : t("traffic.tabConnections");
  };

  return (
    <View class="flex-1 min-h-0 border-t border-border">
      <View class="px-6 py-2.5 border-b border-border bg-card/35 flex-row items-center justify-between gap-2">
        <SegmentedControl<"ranking" | "connections">
          compact
          options={[
            { value: "ranking", label: t("traffic.tabRanking") },
            { value: "connections", label: connTabLabel() },
          ]}
          value={trafficSubTab}
          onChange={(v) => trafficSubTab.set(v)}
        />
        <If when={trafficSubTab() === "connections"}>
          <Text class="text-xs text-muted-foreground tabular-nums">
            ↓ {formatBytes(connectionsTotals().down)} · ↑ {formatBytes(connectionsTotals().up)}
          </Text>
        </If>
      </View>

      <If when={trafficSubTab() === "ranking"} else={<MinimalConnectionsView />}>
        <RankingView />
      </If>
    </View>
  );
}