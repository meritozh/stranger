import { safeAreaInsets, Scroll, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes, formatSpeed, formatVpnStatus } from "../../api/native";
import { SubscriptionUsageBar } from "../../components/SubscriptionUsageBar";
import { ThroughputChartCard } from "../../components/ThroughputChartCard";
import { createDashboardController } from "../../features/dashboard";
import {
  appSettings,
  busyAction,
  coreStatus,
  switchOutboundMode,
  telemetry,
  toggleCoreRunning,
  updateAppSettings,
} from "../../store/appStore";
import type { OutboundMode } from "../../types";
import {
  ActionButton,
  Card,
  MetricTile,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  ToggleRow,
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

  return (
    <NavPage
      title={t("nav.dashboard")}
      headerLargeTitle
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <Scroll
        class="flex-1 bg-background"
        keyboardDismissMode="on-drag"
        refreshing={ctrl.refreshing()}
        onRefresh={() => void ctrl.handleRefresh()}
        contentClass="px-4 pt-2 gap-4"
        contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
        scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
      >
        <Card class="p-4 gap-3.5">
          <View class="gap-3">
            <View class="gap-1">
              <View class="flex-row items-center justify-between gap-2 flex-wrap">
                <Text class="text-lg font-bold text-foreground">
                  {coreStatus().running
                    ? t("dashboard.heroActive")
                    : t("dashboard.heroIdle")}
                </Text>
                <StatusPill
                  label={
                    coreStatus().running
                      ? coreStatus().coreVersion
                        ? `mihomo ${coreStatus().coreVersion}`
                        : t("dashboard.tunnelRunning")
                      : formatVpnStatus(coreStatus().vpnStatus)
                  }
                  tone={coreStatus().running ? "success" : "neutral"}
                />
              </View>
              <Text class="text-xs text-muted-foreground">
                {appSettings().controllerMode === "remote"
                  ? t("dashboard.currentConfig", {
                      profile: ctrl.configLabel(),
                      url: coreStatus().controllerUrl,
                    })
                  : t("dashboard.currentProfileOnly", {
                      profile: ctrl.configLabel(),
                    })}
              </Text>
            </View>

            <ActionButton
              fullWidth
              label={
                coreStatus().running
                  ? t("dashboard.stopProxy")
                  : t("dashboard.startProxy")
              }
              icon={coreStatus().running ? "stop" : "play"}
              variant={coreStatus().running ? "danger" : "primary"}
              busy={busyAction() === "start" || busyAction() === "stop"}
              onPress={() => {
                triggerSelectionHaptic();
                void toggleCoreRunning();
              }}
            />
          </View>

          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("dashboard.outboundMode")}
            </Text>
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
          </View>

          <If when={ctrl.subscriptionCards().length > 0}>
            <View class="gap-2">
              <Each of={ctrl.subscriptionCards()} key={(c) => c.id}>
                {(c) => (
                  <SubscriptionUsageBar label={c().name} info={c().info} pct={c().pct} />
                )}
              </Each>
            </View>
          </If>
        </Card>

        <View class="gap-3">
          <View class="flex-row gap-3">
            <MetricTile
              label={t("dashboard.metricDownload")}
              value={formatSpeed(telemetry().down)}
              sub={t("dashboard.metricUploadSub", { speed: formatSpeed(telemetry().up) })}
              icon="arrowDown"
            />
            <MetricTile
              label={t("dashboard.metricTotal")}
              value={formatBytes(telemetry().downTotal + telemetry().upTotal)}
              sub={t("dashboard.metricTotalSub", {
                down: formatBytes(telemetry().downTotal),
                up: formatBytes(telemetry().upTotal),
              })}
              icon="activity"
            />
          </View>
          <View class="flex-row gap-3">
            <MetricTile
              label={t("dashboard.metricConnections")}
              value={String(telemetry().activeConnections)}
              sub={t("dashboard.metricPortSub", { port: appSettings().mixedPort })}
              icon="network"
            />
            <MetricTile
              label={t("dashboard.metricMemory")}
              value={formatBytes(telemetry().memory)}
              sub={formatVpnStatus(coreStatus().vpnStatus)}
              icon="shield"
            />
          </View>
        </View>

        <ThroughputChartCard
          downSpeed={telemetry().down}
          upSpeed={telemetry().up}
          data={ctrl.chartData()}
          maxY={ctrl.maxChartY()}
        />

        <Card>
          <SectionHeader
            title={t("dashboard.extensionTitle")}
            subtitle={t("dashboard.extensionSub")}
            right={
              <StatusPill
                label={formatVpnStatus(coreStatus().vpnStatus)}
                tone={coreStatus().running ? "success" : "neutral"}
              />
            }
          />
          <ToggleRow
            title={t("dashboard.onDemandTitle")}
            description={t("dashboard.onDemandDesc")}
            checked={appSettings().vpnOnDemand}
            onChange={(checked) => void updateAppSettings({ vpnOnDemand: checked })}
          />
        </Card>

        <View class="gap-4">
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
              <View class="gap-2">
                <Each of={ctrl.topGroups()} key={(g) => g.name}>
                  {(g) => (
                    <Button
                      onPress={() => navigateMobile("proxies")}
                      class="min-h-[48px] flex-row items-center justify-between gap-2 rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5 active:bg-accent transition-colors duration-150"
                    >
                      <View class="flex-1 min-w-0 gap-0.5">
                        <Text class="line-clamp-1 text-xs font-semibold text-foreground">
                          {g().name}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {t("dashboard.groupNodesCount", {
                            type: g().type,
                            count: g().all.length,
                          })}
                        </Text>
                      </View>
                      <StatusPill label={g().now || "-"} tone="primary" />
                    </Button>
                  )}
                </Each>
              </View>
            </If>
          </Card>

          <Card>
            <SectionHeader
              title={t("dashboard.overridesGlance")}
              right={
                <ActionButton
                  label={t("dashboard.manageOverrides")}
                  variant="ghost"
                  size="sm"
                  onPress={() => navigateMobile("profiles")}
                />
              }
            />
            <If
              when={ctrl.enabledRuleProviders().length > 0 || ctrl.enabledOverrides().length > 0}
              else={
                <Text class="text-xs text-muted-foreground py-2">
                  {t("dashboard.overridesEmpty")}
                </Text>
              }
            >
              <View class="gap-2">
                <Each of={ctrl.enabledRuleProviders()} key={(rp) => rp.id}>
                  {(rp) => (
                    <View class="flex-row items-center justify-between gap-2 rounded-(--radius) border border-border bg-surface-elevated px-3 py-2">
                      <View class="flex-1 min-w-0 gap-0.5">
                        <Text class="text-xs font-semibold text-foreground">{rp().name}</Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {rp().providerType || "http"} · {rp().behavior} · {rp().format}
                        </Text>
                      </View>
                      <StatusPill label={t("ruleProviders.badge")} tone="primary" />
                    </View>
                  )}
                </Each>
                <Each of={ctrl.enabledOverrides()} key={(o) => o.id}>
                  {(o) => (
                    <View class="flex-row items-center justify-between rounded-(--radius) border border-border bg-surface-elevated px-3 py-2">
                      <View class="flex-1 gap-0.5">
                        <Text class="text-xs font-semibold text-foreground">
                          {o().name}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {o().description || t("dashboard.customOverrideDesc")}
                        </Text>
                      </View>
                      <StatusPill label={t("status.enabled")} tone="success" />
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </Card>
        </View>
      </Scroll>
    </NavPage>
  );
}
