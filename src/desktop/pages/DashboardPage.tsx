import { effect, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { api, formatBytes, formatSpeed, formatVpnStatus } from "../../api/native";
import { SubscriptionUsageBar } from "../../components/SubscriptionUsageBar";
import { createDashboardController } from "../../features/dashboard";
import { buildTrafficRuleForItem, formatServiceTag } from "../../features/traffic";
import {
  activeTab,
  alertKindLabel,
  applyTrafficRule,
  coreStatus,
  coreTransition,
  dismissTrafficAlert,
  supportsProcessRouting,
  telemetry,
  trafficAlerts,
  trafficSubTab,
} from "../../store/appStore";
import type { TrafficRankItem } from "../../types";
import {
  ActionButton,
  Card,
  Divider,
  Icon,
  SectionHeader,
  SegmentedControl,
  StatusPill,
} from "../../ui";

type TopProxyDim = "process" | "host";

export function DashboardPage() {
  const ctrl = createDashboardController();
  const topDim = signal<TopProxyDim>(supportsProcessRouting ? "process" : "host");
  const topProxyItems = signal<TrafficRankItem[]>([]);
  const applyingKey = signal<string | null>(null);

  const loadTopProxy = async () => {
    try {
      const res = await api.trafficStats({
        rangeDays: 1,
        groupBy: topDim(),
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
    topDim();
    coreStatus().running;
    void Promise.resolve().then(() => loadTopProxy());
  });

  const handleQuickDirect = async (item: TrafficRankItem) => {
    if (applyingKey()) return;
    applyingKey.set(item.name);
    try {
      const rule = buildTrafficRuleForItem(item, topDim(), "DIRECT");
      await applyTrafficRule(rule);
      await loadTopProxy();
    } finally {
      applyingKey.set(null);
    }
  };

  return (
    <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
      {/* 1. Compact Status & Subscription Card */}
      <Card class="p-5 gap-4">
        <View class="flex-row items-center justify-between gap-4 flex-wrap">
          <View class="flex-1 min-w-[220px] gap-1">
            <View class="flex-row items-center gap-2.5 flex-wrap">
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
            <Text class="text-xs text-muted-foreground">
              {t("dashboard.currentProfileOnly", { profile: ctrl.configLabel() })}
            </Text>
          </View>

          <View class="items-end gap-1">
            <View class="flex-row items-center gap-3.5">
              <View class="flex-row items-center gap-1">
                <Icon name="arrowDown" size={12} tone="primary" />
                <Text class="text-[13px] font-semibold text-foreground tabular-nums">
                  {formatSpeed(telemetry().down)}
                </Text>
              </View>
              <View class="flex-row items-center gap-1">
                <Icon name="arrowUp" size={12} tone="success" />
                <Text class="text-[13px] font-semibold text-foreground tabular-nums">
                  {formatSpeed(telemetry().up)}
                </Text>
              </View>
            </View>
            <Text class="text-[11px] text-muted-foreground tabular-nums">
              {t("dashboard.sessionTotal", {
                bytes: formatBytes(telemetry().downTotal + telemetry().upTotal),
              })}
            </Text>
          </View>
        </View>

        <If when={Boolean(coreStatus().lastError)}>
          <View class="rounded-(--radius) border border-destructive/30 bg-destructive/10 px-3 py-2">
            <Text class="text-xs text-destructive">{coreStatus().lastError ?? ""}</Text>
          </View>
        </If>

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
            <View class="flex-row items-center gap-2">
              <Icon name="bolt" size={14} tone="warning" />
              <Text class="text-[13px] font-semibold text-foreground">
                {t("dashboard.alertsBannerTitle", { count: trafficAlerts().length })}
              </Text>
            </View>
            <ActionButton
              label={t("dashboard.viewAllTraffic")}
              variant="ghost"
              size="sm"
              onPress={() => {
                trafficSubTab.set("ranking");
                activeTab.set("traffic");
              }}
            />
          </View>

          <View>
            <Each of={trafficAlerts().slice(0, 2)} key={(a) => a.id}>
              {(alert, idx) => (
                <View>
                  <If when={idx() > 0}>
                    <Divider />
                  </If>
                  <View class="py-2 flex-row items-center justify-between gap-3 flex-wrap">
                    <View class="flex-1 min-w-[220px] gap-0.5">
                      <View class="flex-row items-center gap-2 flex-wrap">
                        <StatusPill
                          label={alertKindLabel(alert().kind)}
                          tone={alert().severity === "high" ? "destructive" : "warning"}
                        />
                        <Text class="text-xs font-semibold text-foreground">
                          {alert().titleTarget}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground tabular-nums">
                          {formatBytes(alert().windowBytes)} · {formatSpeed(alert().avgBps)}
                        </Text>
                      </View>
                      <Text class="text-[11px] font-mono text-primary">
                        {alert().suggestedRule}
                      </Text>
                    </View>
                    <View class="flex-row items-center gap-1.5">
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

      {/* 3. Two-Column Glance: Top Proxy Consumers + Policy Groups */}
      <View class="flex-row flex-wrap gap-4">
        <Card class="flex-1 min-w-[300px]">
          <SectionHeader
            title={t("dashboard.topProxyTitle")}
            right={
              <View class="flex-row items-center gap-2">
                <If when={supportsProcessRouting}>
                  <SegmentedControl<TopProxyDim>
                    compact
                    options={[
                      { value: "process", label: t("traffic.colProcess") },
                      { value: "host", label: t("traffic.colHost") },
                    ]}
                    value={topDim}
                    onChange={(v) => topDim.set(v)}
                  />
                </If>
                <ActionButton
                  label={t("dashboard.viewAllTraffic")}
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    trafficSubTab.set("ranking");
                    activeTab.set("traffic");
                  }}
                />
              </View>
            }
          />
          <If
            when={topProxyItems().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-3">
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
                    <View class="min-h-[46px] flex-row items-center justify-between gap-2.5 py-2">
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

        <Card class="flex-1 min-w-[260px]">
          <SectionHeader
            title={t("dashboard.groupsGlance")}
            right={
              <ActionButton
                label={t("dashboard.allPolicies")}
                variant="ghost"
                size="sm"
                onPress={() => activeTab.set("proxies")}
              />
            }
          />
          <If
            when={ctrl.topGroups().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-3">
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
                      onPress={() => activeTab.set("proxies")}
                      class="min-h-[46px] flex-row items-center justify-between gap-2 px-1 py-2.5 hover:bg-accent/60 active:bg-accent transition-colors duration-150"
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
      </View>
    </Scroll>
  );
}