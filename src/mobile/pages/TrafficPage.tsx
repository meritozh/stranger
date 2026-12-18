import { Clipboard, List, safeAreaInsets, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes, formatSpeed } from "../../api/native";
import {
  createTrafficController,
  formatItemRuleSummary,
  formatServiceTag,
  type GroupBy,
  type RangeOption,
} from "../../features/traffic";
import {
  alertKindLabel,
  applyTrafficRule,
  dismissTrafficAlert,
  ignoreTrafficAlertKey,
  showToast,
  supportsProcessRouting,
} from "../../store/appStore";
import type { TrafficFilter, TrafficRankItem } from "../../types";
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
  StatusPill,
  TextField,
  triggerSelectionHaptic,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

export function TrafficPage() {
  const insets = safeAreaInsets();
  const ctrl = createTrafficController();

  return (
    <NavPage
      title={t("nav.traffic")}
      headerLargeTitle={false}
      popOnSwipe
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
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
                { value: "service", label: t("traffic.byService") },
                { value: "host", label: t("traffic.byHost") },
              ]}
              value={ctrl.groupBy}
              onChange={(v) => {
                ctrl.selectedName.set(null);
                ctrl.groupBy.set(v);
              }}
            />
          </View>

          <SegmentedControl<TrafficFilter>
            compact
            fullWidth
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

          <View class="flex-row items-center gap-2">
            <TextField
              search
              returnKeyType="search"
              value={ctrl.query()}
              onChange={(v) => ctrl.query.set(v)}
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
                  <View class="py-2.5 gap-2">
                    <View class="flex-row items-center justify-between gap-2">
                      <Text class="flex-1 min-w-0 line-clamp-1 text-[13px] font-semibold text-foreground">
                        {alert().titleTarget}
                      </Text>
                      <StatusPill
                        label={alertKindLabel(alert().kind)}
                        tone={alert().severity === "high" ? "destructive" : "warning"}
                      />
                    </View>
                    <Text class="text-[11px] text-muted-foreground tabular-nums">
                      {t("traffic.alertWindowMeta", {
                        secs: alert().windowSecs,
                        bytes: formatBytes(alert().windowBytes),
                        speed: formatSpeed(alert().avgBps),
                        rule: alert().rule || "MATCH",
                        policy: alert().policy || "DIRECT",
                      })}
                    </Text>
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

        <View class="px-4 py-2.5 border-b border-border bg-card/35">
          <View class="grid grid-cols-3 auto-rows-fr gap-2">
            <View class="min-w-0 w-full h-full rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
              <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                {t("traffic.summaryTotal")}
              </Text>
              <Text class="line-clamp-1 text-sm font-bold text-foreground tabular-nums">
                {formatBytes(ctrl.report().totalBytes)}
              </Text>
              <Text class="line-clamp-1 text-[10px] text-muted-foreground tabular-nums">
                {t("traffic.summaryConnections", {
                  count: ctrl.report().totalConnections,
                })}
              </Text>
            </View>

            <View class="min-w-0 w-full h-full rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
              <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                {t("traffic.summaryProxy")}
              </Text>
              <Text class="line-clamp-1 text-sm font-bold text-primary tabular-nums">
                {formatBytes(ctrl.report().proxyBytes)}
              </Text>
              <Text class="line-clamp-1 text-[10px] text-muted-foreground tabular-nums">
                {t("traffic.summaryMatchProxy", {
                  bytes: formatBytes(ctrl.report().matchProxyBytes),
                })}
              </Text>
            </View>

            <View class="min-w-0 w-full h-full rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
              <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                {t("traffic.summaryStreaming")}
              </Text>
              <Text class="line-clamp-1 text-sm font-bold text-success tabular-nums">
                {formatBytes(ctrl.report().streamingBytes)}
              </Text>
            </View>
          </View>
        </View>

        <List<TrafficRankItem>
          each={ctrl.report().items}
          keyExtractor={(item) => item.name}
          estimatedItemSize={82}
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
              selected={ctrl.selectedName() === item().name}
              onPress={() => {
                triggerSelectionHaptic();
                ctrl.selectedName.set(item().name);
              }}
              class={`px-4 py-3 gap-1.5 border-b border-border active:bg-accent transition-colors duration-150 ${
                ctrl.selectedName() === item().name ? "bg-primary/8" : "bg-transparent"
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

              <View class="flex-row items-center gap-1.5 flex-wrap">
                <If when={formatServiceTag(item())}>
                  <StatusPill label={formatServiceTag(item())} tone="primary" />
                </If>
                <If when={item().proxyBytes > 0}>
                  <StatusPill
                    label={`${t("traffic.summaryProxy")} ${item().proxyPct.toFixed(0)}%`}
                    tone="warning"
                  />
                </If>
                <If when={item().lastRule || item().lastPolicy}>
                  <Text class="text-[11px] text-muted-foreground line-clamp-1">
                    {formatItemRuleSummary(item())}
                  </Text>
                </If>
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
                  <DetailRow label={t("traffic.colTotal")} value={formatBytes(item().total)} />
                  <DetailRow
                    label={t("traffic.summaryProxy")}
                    value={`${formatBytes(item().proxyBytes)} (${item().proxyPct.toFixed(0)}%)`}
                  />
                  <If when={formatServiceTag(item())}>
                    <DetailRow label={t("traffic.colCategory")} value={formatServiceTag(item())} />
                  </If>
                  <DetailRow
                    label={t("traffic.colRule")}
                    value={formatItemRuleSummary(item())}
                  />
                  <DetailRow
                    label={t("traffic.colDownload")}
                    value={formatBytes(item().download)}
                  />
                  <DetailRow
                    label={t("traffic.colUpload")}
                    value={formatBytes(item().upload)}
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
                  <View class="flex-row items-center gap-2">
                    <View class="flex-1">
                      <ActionButton
                        fullWidth
                        label={t("traffic.copyRuleDirect")}
                        size="sm"
                        onPress={() => void ctrl.copyRuleSnippet("DIRECT")}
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
                </View>
              </View>
            )}
          </If>
        </BottomSheet>
      </View>
    </NavPage>
  );
}