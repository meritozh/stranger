import { Clipboard, List, safeAreaInsets, signal, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes, formatSpeed } from "../../api/native";
import {
  createConnectionsController,
  formatRuleSummary,
  hostDisplayName,
  type StatusFilter,
} from "../../features/connections";
import {
  buildTrafficRuleForItem,
  createTrafficController,
  formatItemRuleSummary,
  formatServiceTag,
  type GroupBy,
  type RangeOption,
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
import type { ConnectionItem, TrafficFilter, TrafficRankItem } from "../../types";
import {
  ActionButton,
  BottomSheet,
  Card,
  DetailRow,
  Divider,
  EmptyState,
  Icon,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SegmentedControl,
  SelectField,
  StatusPill,
  TextField,
  triggerSelectionHaptic,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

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

function MobileRankingView() {
  const insets = safeAreaInsets();
  const ctrl = createTrafficController({
    initialGroupBy: "host",
    initialSort: { key: "proxy", direction: "descending" },
  });
  const busyKey = signal<string | null>(null);

  const proxyShareLabel = () => {
    const r = ctrl.report();
    if (r.totalBytes <= 0) return "0%";
    return `${((r.proxyBytes * 100) / r.totalBytes).toFixed(1)}%`;
  };

  const handleQuickDirect = async (item: TrafficRankItem) => {
    if (busyKey()) return;
    busyKey.set(item.name);
    try {
      const rule = buildTrafficRuleForItem(item, ctrl.effectiveGroupBy(), "DIRECT");
      await applyTrafficRule(rule);
    } finally {
      busyKey.set(null);
    }
  };

  return (
    <View class="flex-1 min-h-0">
      <View class="px-4 py-2.5 gap-2 border-b border-border">
        <View class="flex-row items-center gap-2">
          <View class="flex-1">
            <SegmentedControl<RangeOption>
              compact
              fullWidth
              options={[
                { value: "1", label: t("traffic.range1d") },
                { value: "3", label: t("traffic.range3d") },
                { value: "7", label: t("traffic.range7d") },
              ]}
              value={ctrl.range}
              onChange={(v) => {
                ctrl.selectedName.set(null);
                ctrl.range.set(v);
              }}
            />
          </View>
          <SegmentedControl<GroupBy>
            compact
            options={[
              { value: "host", label: t("traffic.byHost") },
              { value: "service", label: t("traffic.byService") },
            ]}
            value={ctrl.groupBy}
            onChange={(v) => {
              ctrl.selectedName.set(null);
              ctrl.groupBy.set(v);
            }}
          />
        </View>

        <View class="flex-row items-center gap-2">
          <TextField
            search
            returnKeyType="search"
            value={ctrl.query()}
            onChange={(v) => ctrl.query.set(v)}
            placeholder={t("traffic.searchPlaceholderHostOnly")}
            class="flex-1 min-w-0"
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
            onChange={(v) => {
              ctrl.selectedName.set(null);
              ctrl.filter.set(v);
            }}
            widthClass="w-28"
          />
          <ActionButton
            label={t("traffic.clearStats")}
            variant="ghost"
            size="sm"
            onPress={() => void ctrl.handleClear()}
          />
        </View>
      </View>

      <If when={ctrl.alerts().length > 0}>
        <View class="px-4 py-2.5 gap-2 border-b border-border bg-warning/8">
          <View class="flex-row items-center justify-between gap-2">
            <View class="flex-row items-center gap-1.5 flex-1 min-w-0">
              <Icon name="bolt" size={13} tone="warning" />
              <Text class="text-xs font-semibold text-foreground line-clamp-1">
                {t("traffic.alertsTitle", { count: ctrl.alerts().length })}
              </Text>
            </View>
            <ActionButton
              label={t("traffic.alertsClearAll")}
              size="sm"
              onPress={() => void dismissTrafficAlert({ all: true })}
            />
          </View>

          <Each of={ctrl.alerts().slice(0, 2)} key={(a) => a.id}>
            {(alert, idx) => (
              <View>
                <If when={idx() > 0}>
                  <Divider />
                </If>
                <View class="py-2 gap-1.5">
                  <View class="flex-row items-center justify-between gap-2">
                    <Text class="flex-1 min-w-0 line-clamp-1 text-[13px] font-semibold text-foreground">
                      {alert().titleTarget}
                    </Text>
                    <StatusPill
                      label={alertKindLabel(alert().kind)}
                      tone={alert().severity === "high" ? "destructive" : "warning"}
                    />
                  </View>
                  <Text class="text-[11px] font-mono text-primary line-clamp-1">
                    {alert().suggestedRule}
                  </Text>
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
      </If>

      <View class="px-4 py-2 border-b border-border bg-card/35">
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

      <List<TrafficRankItem>
        each={ctrl.report().items}
        keyExtractor={(item) => item.name}
        estimatedItemSize={72}
        keyboardDismissMode="on-drag"
        refreshing={ctrl.refreshing()}
        onRefresh={() => void ctrl.fetchStats(true)}
        class="flex-1 min-h-0"
        contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
        scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
        empty={
          <View class="px-4 pt-4">
            <EmptyState
              icon="barChart"
              title={t("traffic.emptyTitle")}
              description={t("traffic.emptyDescHostOnly")}
            />
          </View>
        }
      >
        {(item) => (
          <View class="px-4 py-3 flex-row items-center gap-2.5 border-b border-border">
            <Button
              selected={ctrl.selectedName() === item().name}
              onPress={() => {
                triggerSelectionHaptic();
                ctrl.selectedName.set(item().name);
              }}
              class="flex-1 min-w-0 gap-1 items-start"
            >
              <View class="flex-row items-center gap-1.5 w-full">
                <Text class="flex-1 min-w-0 line-clamp-1 text-[14px] font-semibold text-foreground">
                  {item().name}
                </Text>
                <If when={Boolean(formatServiceTag(item()))}>
                  <StatusPill label={formatServiceTag(item())} tone="primary" />
                </If>
              </View>
              <View class="flex-row items-center gap-2 flex-wrap">
                <Text
                  class={`text-xs tabular-nums ${
                    item().proxyBytes > 0
                      ? "font-semibold text-primary"
                      : "text-muted-foreground"
                  }`}
                >
                  {item().proxyBytes > 0
                    ? `${t("traffic.summaryProxy")} ${formatBytes(item().proxyBytes)} (${item().proxyPct.toFixed(0)}%)`
                    : formatBytes(item().total)}
                </Text>
                <If when={Boolean(item().lastRule || item().lastPolicy)}>
                  <Text class="text-[11px] text-muted-foreground line-clamp-1">
                    · {formatItemRuleSummary(item())}
                  </Text>
                </If>
              </View>
            </Button>
            <ActionButton
              label={t("traffic.quickDirect")}
              size="sm"
              busy={busyKey() === item().name}
              onPress={() => void handleQuickDirect(item())}
            />
          </View>
        )}
      </List>

      <BottomSheet
        open={ctrl.selectedItem() !== null}
        onClose={() => ctrl.selectedName.set(null)}
        accessibilityLabel={ctrl.selectedItem()?.name ?? t("nav.traffic")}
      >
        <If when={ctrl.selectedItem()}>
          {(item) => (
            <View class="gap-3">
              <View class="flex-row items-center justify-between gap-2">
                <Text class="flex-1 min-w-0 line-clamp-1 text-[15px] font-semibold text-foreground">
                  {item().name}
                </Text>
                <StatusPill label={`${item().sharePct.toFixed(1)}%`} tone="primary" />
              </View>

              <Card class="p-3">
                <DetailRow
                  label={t("traffic.summaryProxy")}
                  value={`${formatBytes(item().proxyBytes)} (${item().proxyPct.toFixed(0)}%)`}
                />
                <DetailRow label={t("traffic.colTotal")} value={formatBytes(item().total)} />
                <DetailRow
                  label={t("traffic.colRule")}
                  value={formatItemRuleSummary(item())}
                />
                <DetailRow
                  label={t("traffic.colConnections")}
                  value={String(item().connections)}
                />
              </Card>

              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <View class="flex-1">
                    <ActionButton
                      fullWidth
                      label={t("traffic.applyRuleDirect")}
                      variant="primary"
                      size="sm"
                      busy={ctrl.applyingRule()}
                      onPress={() => void ctrl.applyRuleSnippet("DIRECT")}
                    />
                  </View>
                  <View class="flex-1">
                    <ActionButton
                      fullWidth
                      label={t("traffic.applyRuleReject")}
                      variant="danger"
                      size="sm"
                      busy={ctrl.applyingRule()}
                      onPress={() => void ctrl.applyRuleSnippet("REJECT")}
                    />
                  </View>
                </View>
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
          )}
        </If>
      </BottomSheet>
    </View>
  );
}

function MobileMinimalConnectionsView() {
  const insets = safeAreaInsets();
  const ctrl = createConnectionsController({ initialStatusFilter: "active" });
  const busyConnId = signal<string | null>(null);

  const handleQuickDirectConn = async (conn: ConnectionItem) => {
    if (busyConnId()) return;
    busyConnId.set(conn.id);
    try {
      const host = hostDisplayName(conn);
      if (host && host !== "-") {
        await applyTrafficRule(buildDirectRuleForHost(host));
      }
    } finally {
      busyConnId.set(null);
    }
  };

  return (
    <View class="flex-1 min-h-0">
      <View testID="connections-toolbar" class="px-4 py-2.5 gap-2 border-b border-border">
        <View class="flex-row items-center justify-between gap-2">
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
          <Text class="text-xs text-muted-foreground tabular-nums">
            ↓ {formatBytes(connectionsTotals().down)} · ↑ {formatBytes(connectionsTotals().up)}
          </Text>
        </View>

        <View class="flex-row items-center gap-2">
          <TextField
            search
            returnKeyType="search"
            value={ctrl.query()}
            onChange={(v) => ctrl.query.set(v)}
            placeholder={
              supportsProcessRouting
                ? t("connections.searchPlaceholder")
                : t("connections.searchPlaceholderHostOnly")
            }
            class="flex-1 min-w-0"
          />
          <ActionButton
            label={connectionsPaused() ? t("connections.resume") : t("connections.pause")}
            icon={connectionsPaused() ? "play" : "stop"}
            size="sm"
            onPress={() => connectionsPaused.update((v) => !v)}
          />
          <ActionButton
            label={t("connections.closeAll")}
            variant="danger"
            size="sm"
            onPress={() => void ctrl.handleCloseAll()}
          />
        </View>
      </View>

      <List<ConnectionItem>
        each={ctrl.filteredConnections().slice(0, 150)}
        keyExtractor={(c) => c.id}
        estimatedItemSize={68}
        keyboardDismissMode="on-drag"
        refreshing={ctrl.refreshing()}
        onRefresh={() => void ctrl.handleRefresh()}
        class="flex-1 min-h-0"
        contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
        scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
        empty={
          <View class="px-4 pt-4">
            <EmptyState
              icon="activity"
              title={t("connections.emptyTitle")}
              description={t("connections.emptyDescHostOnly")}
            />
          </View>
        }
      >
        {(c) => (
          <Button
            selected={ctrl.selectedConnId() === c().id}
            onPress={() => {
              triggerSelectionHaptic();
              ctrl.selectedConnId.set(c().id);
            }}
            class={`px-4 py-3 gap-1 border-b border-border active:bg-accent transition-colors duration-150 ${
              ctrl.selectedConnId() === c().id ? "bg-primary/8" : "bg-transparent"
            }`}
          >
            <View class="flex-row items-center justify-between gap-2">
              <Text class="flex-1 min-w-0 line-clamp-1 text-[14px] font-semibold text-foreground">
                {hostDisplayName(c())}
              </Text>
              <Text class="text-xs font-medium text-primary tabular-nums">
                {formatBytes(c().download + c().upload)}
              </Text>
            </View>
            <View class="flex-row items-center justify-between gap-2">
              <Text class="flex-1 min-w-0 line-clamp-1 text-xs text-muted-foreground">
                {formatRuleSummary(c())}
              </Text>
              <If when={c().downloadSpeed > 0 || c().uploadSpeed > 0}>
                <Text class="text-[11px] text-muted-foreground tabular-nums">
                  ↓ {formatSpeed(c().downloadSpeed)}
                </Text>
              </If>
            </View>
          </Button>
        )}
      </List>

      <BottomSheet
        open={ctrl.selectedConn() !== null}
        onClose={() => ctrl.selectedConnId.set(null)}
        accessibilityLabel={t("connections.boxInfo")}
      >
        <If when={ctrl.selectedConn()}>
          {(conn) => (
            <View class="gap-3">
              <View class="flex-row items-center justify-between gap-2">
                <Text class="flex-1 min-w-0 line-clamp-1 text-[15px] font-semibold text-foreground">
                  {hostDisplayName(conn())}
                </Text>
                <StatusPill
                  label={
                    conn().status === "active" ? t("status.active") : t("status.closed")
                  }
                  tone={conn().status === "active" ? "success" : "neutral"}
                />
              </View>

              <Card class="p-3">
                <DetailRow
                  label={t("connections.proxyChain")}
                  value={[...conn().chains].reverse().join(" → ") || "DIRECT"}
                />
                <DetailRow
                  label={t("connections.matchedRule")}
                  value={formatRuleSummary(conn())}
                />
                <DetailRow
                  label={t("connections.destIp")}
                  value={`${conn().metadata.destinationIP || "-"}:${conn().metadata.destinationPort || "-"} · ${(conn().metadata.network || "TCP").toUpperCase()}`}
                />
                <DetailRow
                  label={t("connections.totalTraffic")}
                  value={`↓ ${formatBytes(conn().download)} · ↑ ${formatBytes(conn().upload)}`}
                />
              </Card>

              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <View class="flex-1">
                    <ActionButton
                      fullWidth
                      label={t("traffic.applyRuleDirect")}
                      variant="primary"
                      size="sm"
                      busy={busyConnId() === conn().id}
                      onPress={() => void handleQuickDirectConn(conn())}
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
                      ctrl.selectedConnId.set(null);
                      void ctrl.handleCloseOne(id);
                    }}
                  />
                </If>
              </View>
            </View>
          )}
        </If>
      </BottomSheet>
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
    <NavPage
      title={t("nav.desktopTraffic")}
      headerLargeTitle={false}
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
        <View class="px-4 py-2 border-b border-border bg-card/35">
          <SegmentedControl<"ranking" | "connections">
            compact
            fullWidth
            options={[
              { value: "ranking", label: t("traffic.tabRanking") },
              { value: "connections", label: connTabLabel() },
            ]}
            value={trafficSubTab}
            onChange={(v) => trafficSubTab.set(v)}
          />
        </View>

        <If when={trafficSubTab() === "ranking"} else={<MobileMinimalConnectionsView />}>
          <MobileRankingView />
        </If>
      </View>
    </NavPage>
  );
}
