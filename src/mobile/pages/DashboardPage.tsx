import { effect, safeAreaInsets, Scroll, signal, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { api, formatBytes, formatSpeed, formatVpnStatus } from "../../api/native";
import { SubscriptionUsageBar } from "../../components/SubscriptionUsageBar";
import { createDashboardController } from "../../features/dashboard";
import { buildTrafficRuleForItem, formatServiceTag } from "../../features/traffic";
import {
  alertKindLabel,
  applyTrafficRule,
  coreStatus,
  coreTransition,
  dismissTrafficAlert,
  isCoreBusy,
  switchOutboundMode,
  telemetry,
  toggleCoreRunning,
  trafficAlerts,
} from "../../store/appStore";
import type { OutboundMode, TrafficRankItem } from "../../types";
import {
  ActionButton,
  Card,
  Divider,
  Icon,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  triggerSelectionHaptic,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";
import { navigateMobile } from "../nav";

export function DashboardPage() {
  const insets = safeAreaInsets();
  const ctrl = createDashboardController();
  const topProxyItems = signal<TrafficRankItem[]>([]);
  const applyingKey = signal<string | null>(null);

  const loadTopProxy = async () => {
    try {
      const res = await api.trafficStats({
        rangeDays: 1,
        groupBy: "host",
        filter: "proxied",
        sortBy: "proxy",
        descending: true,
        query: "",
      });
      topProxyItems.set((res.items ?? []).slice(0, 5));
    } catch {
      // ignore transient fetch errors
    }
  };

  effect(() => {
    coreStatus().running;
    void Promise.resolve().then(() => loadTopProxy());
  });

  const handlePullRefresh = async () => {
    await Promise.all([ctrl.handleRefresh(), loadTopProxy()]);
  };

  const handleQuickDirect = async (item: TrafficRankItem) => {
    if (applyingKey()) return;
    applyingKey.set(item.name);
    try {
      const rule = buildTrafficRuleForItem(item, "host", "DIRECT");
      await applyTrafficRule(rule);
      await loadTopProxy();
    } finally {
      applyingKey.set(null);
    }
  };

  return (
    <NavPage
      title={t("nav.mobileHome")}
      headerLargeTitle
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <Scroll
        class="flex-1 bg-background"
        keyboardDismissMode="on-drag"
        refreshing={ctrl.refreshing()}
        onRefresh={() => void handlePullRefresh()}
        contentClass="px-4 pt-2 gap-4"
        contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
        scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
      >
        {/* 1. Compact Status, Mode & Subscription Card */}
        <Card class="p-4 gap-3.5">
          <View class="gap-3">
            <View class="gap-1">
              <View class="flex-row items-center justify-between gap-2 flex-wrap">
                <Text class="text-lg font-bold text-foreground">
                  {coreTransition() === "starting"
                    ? t("dashboard.heroStarting")
                    : coreTransition() === "stopping"
                      ? t("dashboard.heroStopping")
                      : coreStatus().running
                        ? t("dashboard.heroActive")
                        : t("dashboard.heroIdle")}
                </Text>
                <StatusPill
                  label={
                    coreTransition() === "starting"
                      ? t("status.connecting")
                      : coreTransition() === "stopping"
                        ? t("status.disconnecting")
                        : coreStatus().running
                          ? t("dashboard.tunnelRunning")
                          : formatVpnStatus(coreStatus().vpnStatus)
                  }
                  tone={
                    coreTransition() !== null
                      ? "warning"
                      : coreStatus().running
                        ? "success"
                        : "neutral"
                  }
                />
              </View>
              <View class="flex-row items-center justify-between gap-2 flex-wrap">
                <Text class="text-xs text-muted-foreground">
                  {t("dashboard.currentProfileOnly", {
                    profile: ctrl.configLabel(),
                  })}
                </Text>
                <Text class="text-[11px] text-muted-foreground tabular-nums">
                  ↓ {formatSpeed(telemetry().down)} · ↑ {formatSpeed(telemetry().up)}
                </Text>
              </View>
            </View>

            <ActionButton
              testID="dashboard-core-toggle"
              fullWidth
              label={
                coreTransition() === "starting"
                  ? t("status.starting")
                  : coreTransition() === "stopping"
                    ? t("status.stopping")
                    : coreStatus().running
                      ? t("dashboard.stopProxy")
                      : t("dashboard.startProxy")
              }
              icon={
                coreTransition() === "starting"
                  ? "play"
                  : coreTransition() === "stopping"
                    ? "stop"
                    : coreStatus().running
                      ? "stop"
                      : "play"
              }
              variant={
                coreTransition() === "starting"
                  ? "primary"
                  : coreTransition() === "stopping"
                    ? "danger"
                    : coreStatus().running
                      ? "danger"
                      : "primary"
              }
              disabled={isCoreBusy()}
              busy={isCoreBusy()}
              onPress={() => {
                triggerSelectionHaptic();
                void toggleCoreRunning();
              }}
            />
            <If when={Boolean(coreStatus().lastError)}>
              <View class="rounded-(--radius) border border-destructive/30 bg-destructive/10 px-3 py-2">
                <Text class="text-xs text-destructive">
                  {coreStatus().lastError ?? ""}
                </Text>
              </View>
            </If>
          </View>

          <SegmentedControl<OutboundMode>
            fullWidth
            options={[
              { value: "rule", label: t("mode.ruleFull") },
              { value: "global", label: t("mode.globalFull") },
              { value: "direct", label: t("mode.directFull") },
            ]}
            value={() => coreStatus().mode}
            onChange={(m) => void switchOutboundMode(m)}
          />

          <If when={ctrl.subscriptionCards().length > 0}>
            <View class="gap-2">
              <Each of={ctrl.subscriptionCards()} key={(c) => c.id}>
                {(c) => (
                  <SubscriptionUsageBar
                    label={c().name}
                    badge={c().badge}
                    info={c().info}
                    pct={c().pct}
                    meta={c().meta}
                  />
                )}
              </Each>
            </View>
          </If>
        </Card>

        {/* 2. Active Traffic / Streaming Alerts Banner */}
        <If when={trafficAlerts().length > 0}>
          <Card class="p-4 gap-2.5 border-warning/35 bg-warning/8">
            <View class="flex-row items-center justify-between gap-2">
              <View class="flex-row items-center gap-1.5 flex-1 min-w-0">
                <Icon name="bolt" size={14} tone="warning" />
                <Text class="text-[13px] font-semibold text-foreground line-clamp-1">
                  {t("dashboard.alertsBannerTitle", { count: trafficAlerts().length })}
                </Text>
              </View>
              <ActionButton
                label={t("dashboard.viewAllTraffic")}
                variant="ghost"
                size="sm"
                onPress={() => navigateMobile("traffic")}
              />
            </View>

            <View>
              <Each of={trafficAlerts().slice(0, 2)} key={(a) => a.id}>
                {(alert, idx) => (
                  <View>
                    <If when={idx() > 0}>
                      <Divider />
                    </If>
                    <View class="py-2.5 gap-1.5">
                      <View class="flex-row items-center justify-between gap-2">
                        <Text class="flex-1 min-w-0 line-clamp-1 text-xs font-semibold text-foreground">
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
                      <View class="flex-row items-center gap-2 pt-0.5">
                        <ActionButton
                          label={t("traffic.applyRuleSuggested")}
                          variant="primary"
                          size="sm"
                          onPress={() => void applyTrafficRule(alert().suggestedRule, alert().id)}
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
          </Card>
        </If>

        {/* 3. Top Proxy Traffic (24h) */}
        <Card>
          <SectionHeader
            title={t("dashboard.topProxyTitle")}
            right={
              <ActionButton
                label={t("dashboard.viewAllTraffic")}
                variant="ghost"
                size="sm"
                onPress={() => navigateMobile("traffic")}
              />
            }
          />
          <If
            when={topProxyItems().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-2">
                {t("dashboard.topProxyEmpty")}
              </Text>
            }
          >
            <View>
              <Each of={topProxyItems()} key={(item) => item.name}>
                {(item, idx) => (
                  <View>
                    <If when={idx() > 0}>
                      <Divider />
                    </If>
                    <View class="min-h-[48px] flex-row items-center justify-between gap-2.5 py-2">
                      <View class="flex-1 min-w-0 gap-0.5">
                        <View class="flex-row items-center gap-1.5">
                          <Text class="line-clamp-1 text-xs font-semibold text-foreground">
                            {item().name}
                          </Text>
                          <If when={Boolean(formatServiceTag(item()))}>
                            <StatusPill label={formatServiceTag(item())} tone="primary" />
                          </If>
                        </View>
                        <Text class="text-[11px] text-muted-foreground tabular-nums">
                          {formatBytes(item().proxyBytes)} ({item().proxyPct.toFixed(0)}%)
                          {item().lastPolicy ? ` · ${item().lastPolicy}` : ""}
                        </Text>
                      </View>
                      <ActionButton
                        label={t("traffic.quickDirect")}
                        size="sm"
                        busy={applyingKey() === item().name}
                        onPress={() => void handleQuickDirect(item())}
                      />
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </Card>

        {/* 4. Policy Groups Glance */}
        <Card>
          <SectionHeader
            title={t("dashboard.groupsGlance")}
            right={
              <ActionButton
                label={t("dashboard.allPolicies")}
                variant="ghost"
                size="sm"
                onPress={() => navigateMobile("proxies")}
              />
            }
          />
          <If
            when={ctrl.topGroups().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-2">
                {t("dashboard.groupsEmpty")}
              </Text>
            }
          >
            <View>
              <Each of={ctrl.topGroups()} key={(g) => g.name}>
                {(g, idx) => (
                  <View>
                    <If when={idx() > 0}>
                      <Divider />
                    </If>
                    <Button
                      onPress={() => navigateMobile("proxies")}
                      class="min-h-[46px] flex-row items-center justify-between gap-2 px-1 py-2.5 active:bg-accent transition-colors duration-150"
                    >
                      <View class="flex-1 min-w-0 gap-0.5">
                        <Text class="line-clamp-1 text-xs font-semibold text-foreground">
                          {g().name}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {t("proxies.nodeCount", { count: g().all.length })}
                        </Text>
                      </View>
                      <StatusPill label={g().now || "-"} tone="primary" />
                    </Button>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </Card>
      </Scroll>
    </NavPage>
  );
}
