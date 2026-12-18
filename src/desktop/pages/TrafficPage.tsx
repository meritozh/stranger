import { Clipboard, Text, View } from "nsh";
import { DataTable } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes, formatSpeed } from "../../api/native";
import {
  createTrafficController,
  formatItemRuleSummary,
  formatServiceTag,
  type GroupBy,
  type RangeOption,
  type TrafficTableRow,
} from "../../features/traffic";
import {
  alertKindLabel,
  applyTrafficRule,
  dismissTrafficAlert,
  ignoreTrafficAlertKey,
  showToast,
  supportsProcessRouting,
} from "../../store/appStore";
import type { TrafficAlertItem, TrafficFilter } from "../../types";
import {
  ActionButton,
  type ContextMenuEntry,
  Divider,
  EmptyState,
  Icon,
  MetricTile,
  openTableContextMenu,
  SegmentedControl,
  StatusPill,
  TextField,
} from "../../ui";

function DesktopAlertsPanel(props: { alerts: () => TrafficAlertItem[] }) {
  return (
    <If when={props.alerts().length > 0}>
      <View class="px-6 py-3 gap-2.5 border-b border-border bg-warning/8">
        <View class="flex-row items-center justify-between gap-2">
          <View class="flex-row items-center gap-2">
            <Icon name="bolt" size={14} tone="warning" />
            <Text class="text-xs font-semibold text-foreground">
              {t("traffic.alertsTitle", { count: props.alerts().length })}
            </Text>
            <Text class="text-xs text-muted-foreground">{t("traffic.alertsSub")}</Text>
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
                <View class="py-2.5 flex-row items-center justify-between gap-3 flex-wrap">
                  <View class="flex-1 min-w-[260px] gap-1">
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
                    <Text class="text-[11px] font-mono text-primary">{alert().suggestedRule}</Text>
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

export function TrafficPage() {
  const ctrl = createTrafficController();

  const proxyShareLabel = () => {
    const r = ctrl.report();
    if (r.totalBytes <= 0) return "0%";
    return `${((r.proxyBytes * 100) / r.totalBytes).toFixed(1)}%`;
  };

  return (
    <View class="flex-1 min-h-0 border-t border-border">
      <View testID="traffic-toolbar" class="py-2 px-6 gap-2 border-b border-border">
        <View
          testID="traffic-filters-row"
          class="w-full flex-row items-center flex-wrap gap-2"
        >
          <SegmentedControl<RangeOption>
            compact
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

          <SegmentedControl<GroupBy>
            compact
            options={
              supportsProcessRouting
                ? [
                    { value: "service", label: t("traffic.byService") },
                    { value: "host", label: t("traffic.byHost") },
                    { value: "process", label: t("traffic.byProcess") },
                  ]
                : [
                    { value: "service", label: t("traffic.byService") },
                    { value: "host", label: t("traffic.byHost") },
                  ]
            }
            value={ctrl.groupBy}
            onChange={(v) => {
              ctrl.selectedName.set(null);
              ctrl.groupBy.set(v);
            }}
          />

          <View testID="traffic-filter-segment">
            <SegmentedControl<TrafficFilter>
              compact
              options={[
                { value: "all", label: t("traffic.filterAll") },
                { value: "streaming", label: t("traffic.filterStreaming") },
                { value: "proxied", label: t("traffic.filterProxied") },
                { value: "match_proxy", label: t("traffic.filterMatchProxy") },
              ]}
              value={ctrl.filter}
              onChange={(v) => {
                ctrl.selectedName.set(null);
                ctrl.filter.set(v);
              }}
            />
          </View>
        </View>

        <View
          testID="traffic-actions-row"
          class="w-full flex-row items-center flex-wrap gap-2"
        >
          <TextField
            search
            value={ctrl.query()}
            onChange={(v) => ctrl.query.set(v)}
            placeholder={
              supportsProcessRouting
                ? t("traffic.searchPlaceholder")
                : t("traffic.searchPlaceholderHostOnly")
            }
            class="flex-1 min-w-[180px]"
          />
          <ActionButton
            testID="traffic-refresh-btn"
            label={t("common.refresh")}
            icon="refresh"
            size="sm"
            busy={ctrl.loading()}
            onPress={() => void ctrl.fetchStats(false)}
          />
          <ActionButton
            testID="traffic-clear-btn"
            label={t("traffic.clearStats")}
            variant="danger"
            size="sm"
            onPress={() => void ctrl.handleClear()}
          />
        </View>
      </View>

      <DesktopAlertsPanel alerts={ctrl.alerts} />

      <View class="px-6 py-3 grid grid-cols-3 auto-rows-fr gap-3 border-b border-border bg-card/35">
        <MetricTile
          label={t("traffic.summaryTotal")}
          value={formatBytes(ctrl.report().totalBytes)}
          sub={t("traffic.summaryConnections", {
            count: ctrl.report().totalConnections,
          })}
          icon="barChart"
        />
        <MetricTile
          label={t("traffic.summaryProxy")}
          value={formatBytes(ctrl.report().proxyBytes)}
          sub={`${proxyShareLabel()} · ${t("traffic.summaryMatchProxy", {
            bytes: formatBytes(ctrl.report().matchProxyBytes),
          })}`}
          icon="globe"
        />
        <MetricTile
          label={t("traffic.summaryStreaming")}
          value={formatBytes(ctrl.report().streamingBytes)}
          sub={`↓ ${formatBytes(ctrl.report().totalDownload)} · ↑ ${formatBytes(ctrl.report().totalUpload)}`}
          icon="play"
        />
      </View>

      <View class="flex-1 min-h-0">
        <DataTable<TrafficTableRow>
          columns={ctrl.columns()}
          data={ctrl.rows()}
          stripe
          resizableColumns
          rowSelectable
          columnSelectable={false}
          rowHeight={30}
          headerHeight={32}
          fontSize={12}
          sort={ctrl.sort()}
          selection={
            ctrl.selectedRowIndex() >= 0 ? { row: ctrl.selectedRowIndex() } : null
          }
          onSortChange={({ sort: next }) => ctrl.sort.set(next)}
          onRowPress={({ row }) => {
            const item = ctrl.report().items[row];
            if (item) ctrl.selectedName.set(item.name);
          }}
          onContextMenu={({ row, x, y }) => {
            if (row == null) return;
            const item = ctrl.report().items[row];
            if (!item) return;
            ctrl.selectedName.set(item.name);
            const isProc = ctrl.isProcessMode();
            const menuItems: ContextMenuEntry[] = [
              {
                type: "item",
                id: isProc ? "copy-proc" : "copy-host",
                label: isProc ? t("contextMenu.copyProcess") : t("contextMenu.copyHost"),
                onSelect: () => {
                  void Clipboard.writeText(item.name);
                  showToast(t("contextMenu.copied", { value: item.name }), "info");
                },
              },
              {
                type: "item",
                id: "apply-direct",
                label: t("traffic.applyRuleDirect"),
                onSelect: () => void ctrl.applyRuleSnippet("DIRECT"),
              },
              {
                type: "item",
                id: "apply-reject",
                label: t("traffic.applyRuleReject"),
                onSelect: () => void ctrl.applyRuleSnippet("REJECT"),
              },
            ];
            openTableContextMenu(x, y, menuItems);
          }}
          onSelectionChange={({ selection }) => {
            if (selection && typeof selection.row === "number") {
              const item = ctrl.report().items[selection.row];
              if (item) ctrl.selectedName.set(item.name);
            } else {
              ctrl.selectedName.set(null);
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

      <If when={ctrl.selectedItem()}>
        {(item) => (
          <View class="border-t border-border bg-card px-6 py-3 flex-row items-center justify-between gap-3 flex-wrap">
            <View class="gap-0.5 flex-1 min-w-[220px]">
              <View class="flex-row items-center gap-2 flex-wrap">
                <Text class="text-[13px] font-semibold text-foreground">{item().name}</Text>
                <If when={formatServiceTag(item())}>
                  <StatusPill label={formatServiceTag(item())} tone="primary" />
                </If>
                <If when={item().lastPolicy}>
                  <StatusPill
                    label={formatItemRuleSummary(item())}
                    tone={item().proxyBytes > 0 ? "warning" : "success"}
                  />
                </If>
              </View>
              <Text class="text-xs text-muted-foreground tabular-nums">
                {t("traffic.colTotal")} {formatBytes(item().total)} ({item().sharePct.toFixed(1)}
                %) · {t("traffic.summaryProxy")} {formatBytes(item().proxyBytes)} (
                {item().proxyPct.toFixed(0)}%) · ↓ {formatBytes(item().download)} · ↑{" "}
                {formatBytes(item().upload)} ·{" "}
                {t("traffic.summaryConnections", { count: item().connections })}
              </Text>
            </View>
            <View class="flex-row items-center gap-2 flex-wrap">
              <ActionButton
                label={t("traffic.applyRuleDirect")}
                variant="primary"
                size="sm"
                busy={ctrl.applyingRule()}
                onPress={() => void ctrl.applyRuleSnippet("DIRECT")}
              />
              <ActionButton
                label={t("traffic.applyRuleReject")}
                variant="danger"
                size="sm"
                busy={ctrl.applyingRule()}
                onPress={() => void ctrl.applyRuleSnippet("REJECT")}
              />
              <ActionButton
                label={t("traffic.copyRuleDirect")}
                size="sm"
                onPress={() => void ctrl.copyRuleSnippet("DIRECT")}
              />
              <ActionButton
                label={t("traffic.copyRuleReject")}
                size="sm"
                onPress={() => void ctrl.copyRuleSnippet("REJECT")}
              />
            </View>
          </View>
        )}
      </If>
    </View>
  );
}