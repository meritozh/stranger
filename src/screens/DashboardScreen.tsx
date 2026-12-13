import { computed, platform, safeAreaInsets, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Area, Grid, Line, Plot, PlotAxis } from "nsh/base/plot";
import { t } from "nsh/i18n";
import {
  extractProxyGroups,
  formatBytes,
  formatExpireDate,
  formatSpeed,
  formatVpnStatus,
} from "../api/native";
import {
  activeProfileId,
  activeTab,
  appSettings,
  busyAction,
  coreStatus,
  overrides,
  profiles,
  proxiesMap,
  refreshStatusAndSettings,
  refreshTelemetry,
  switchOutboundMode,
  telemetry,
  toggleCoreRunning,
  updateAppSettings,
} from "../store/appStore";
import type { OutboundMode } from "../types";
import {
  ActionButton,
  Card,
  Icon,
  MetricTile,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  ToggleRow,
  triggerSelectionHaptic,
} from "../ui";

export function DashboardScreen() {
  const insets = safeAreaInsets();
  const refreshing = signal(false);

  const handleRefresh = async () => {
    refreshing.set(true);
    try {
      await refreshStatusAndSettings();
      await refreshTelemetry();
    } finally {
      refreshing.set(false);
    }
  };

  const activeProfile = computed(() => {
    const id = activeProfileId();
    return profiles().find((p) => p.id === id) ?? profiles()[0] ?? null;
  });

  const enabledOverrides = computed(() => overrides().filter((o) => o.enabled));

  const topGroups = computed(() =>
    extractProxyGroups(proxiesMap(), coreStatus().mode).slice(0, 4),
  );

  const chartData = computed(() => {
    const hist = telemetry().history;
    const minPoints = 24;
    const rows: Array<{ idx: number; downKb: number; upKb: number }> = [];
    const pad = Math.max(0, minPoints - hist.length);
    for (let i = 0; i < pad; i++) {
      rows.push({ idx: i, downKb: 0, upKb: 0 });
    }
    hist.forEach((pt, i) => {
      rows.push({
        idx: pad + i,
        downKb: Math.round((pt.down / 1024) * 10) / 10,
        upKb: Math.round((pt.up / 1024) * 10) / 10,
      });
    });
    return rows;
  });

  const maxChartY = computed(() => {
    let maxVal = 64;
    for (const r of chartData()) {
      if (r.downKb > maxVal) maxVal = r.downKb;
      if (r.upKb > maxVal) maxVal = r.upKb;
    }
    return Math.ceil(maxVal * 1.25);
  });

  const subUsagePct = computed(() => {
    const info = activeProfile()?.subscriptionInfo;
    if (!info || !info.total) return null;
    const used = info.upload + info.download;
    return Math.min(100, Math.round((used / info.total) * 100));
  });

  return (
    <Scroll
      class="flex-1"
      keyboardDismissMode="on-drag"
      refreshing={!platform.desktop ? refreshing() : undefined}
      onRefresh={!platform.desktop ? () => void handleRefresh() : undefined}
      contentClass={`${platform.desktop ? "px-6 pb-10" : "px-4"} pt-2 gap-4`}
      contentStyle={
        platform.desktop ? undefined : { paddingBottom: mobileScrollBottomPadding(insets().bottom) }
      }
      scrollbarInset={
        platform.desktop ? undefined : { bottom: mobileScrollbarBottomInset(insets().bottom) }
      }
    >
      <Card class={platform.desktop ? "p-5 gap-4" : "p-4 gap-3.5"}>
        <If
          when={platform.desktop}
          else={
            <View class="gap-3">
              <View class="gap-1">
                <View class="flex-row items-center justify-between gap-2 flex-wrap">
                  <Text class="text-lg font-bold text-foreground">
                    {coreStatus().running ? t("dashboard.heroActive") : t("dashboard.heroIdle")}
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
                        profile: activeProfile()?.name ?? t("dashboard.noProfileSelected"),
                        url: coreStatus().controllerUrl,
                      })
                    : t("dashboard.currentProfileOnly", {
                        profile: activeProfile()?.name ?? t("dashboard.noProfileSelected"),
                      })}
                </Text>
              </View>

              <ActionButton
                fullWidth
                label={coreStatus().running ? t("dashboard.stopProxy") : t("dashboard.startProxy")}
                icon={coreStatus().running ? "stop" : "play"}
                variant={coreStatus().running ? "danger" : "primary"}
                busy={busyAction() === "start" || busyAction() === "stop"}
                onPress={() => {
                  triggerSelectionHaptic();
                  void toggleCoreRunning();
                }}
              />
            </View>
          }
        >
          <View class="flex-row items-center justify-between gap-4 flex-wrap">
            <View class="flex-1 gap-1.5">
              <View class="flex-row items-center gap-2.5 flex-wrap">
                <Text class="text-lg font-bold text-foreground">
                  {coreStatus().running ? t("dashboard.heroActive") : t("dashboard.heroIdle")}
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
                {t("dashboard.currentConfig", {
                  profile: activeProfile()?.name ?? t("dashboard.noProfileSelected"),
                  url: coreStatus().controllerUrl,
                })}
              </Text>
            </View>

            <ActionButton
              label={coreStatus().running ? t("dashboard.stopProxy") : t("dashboard.startProxy")}
              icon={coreStatus().running ? "stop" : "play"}
              variant={coreStatus().running ? "danger" : "primary"}
              busy={busyAction() === "start" || busyAction() === "stop"}
              onPress={() => void toggleCoreRunning()}
            />
          </View>
        </If>

        <If when={!platform.desktop}>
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
        </If>

        <If when={activeProfile()?.subscriptionInfo}>
          {(info) => {
            const used = () => info().upload + info().download;
            const total = () => info().total;
            const pct = () => subUsagePct() ?? 0;
            return (
              <View class="rounded-(--radius) bg-surface-elevated border border-border p-3 gap-2">
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs font-medium text-foreground tabular-nums">
                    {t("dashboard.subUsage", {
                      used: formatBytes(used()),
                      total: formatBytes(total()),
                    })}
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    {t("dashboard.expireAt", { date: formatExpireDate(info().expire) })}
                  </Text>
                </View>
                <ProgressBar value={pct()} accessibilityLabel={t("dashboard.subProgressA11y")} />
              </View>
            );
          }}
        </If>
      </Card>

      <If
        when={platform.desktop}
        else={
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
        }
      >
        <View class="flex-row flex-wrap gap-3">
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
      </If>

      <Card>
        <SectionHeader
          title={t("dashboard.throughputTitle")}
          subtitle={t("dashboard.throughputSub")}
          right={
            <View class="flex-row items-center gap-3">
              <View class="flex-row items-center gap-1">
                <Icon name="arrowDown" size={12} tone="primary" />
                <Text class="text-xs font-semibold text-primary tabular-nums">
                  {formatSpeed(telemetry().down)}
                </Text>
              </View>
              <View class="flex-row items-center gap-1">
                <Icon name="arrowUp" size={12} tone="success" />
                <Text class="text-xs font-semibold text-success tabular-nums">
                  {formatSpeed(telemetry().up)}
                </Text>
              </View>
            </View>
          }
        />
        <View class="pl-9 pr-1 pt-2 pb-1">
          <Plot
            data={chartData()}
            x="idx"
            y="downKb"
            yScale={{ type: "linear", domain: [0, maxChartY()] }}
            accessibilityLabel={t("dashboard.throughputA11y")}
            class="h-32 w-full"
          >
            <Grid
              y={[0, Math.round(maxChartY() / 2), maxChartY()]}
              class="stroke-border"
            />
            <PlotAxis
              placement="left"
              labelPlacement="outside"
              tickValues={[0, Math.round(maxChartY() / 2), maxChartY()]}
              labelClass="text-[11px] text-muted-foreground pr-2 tabular-nums"
            />
            <Area y1="downKb" class="fill-chart-1/18" />
            <Line y="downKb" class="stroke-chart-1 stroke-2" />
            <Line y="upKb" class="stroke-chart-2 stroke-2" />
          </Plot>
        </View>
      </Card>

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

      <View class={platform.desktop ? "flex-row flex-wrap gap-4" : "gap-4"}>
        <Card class={platform.desktop ? "flex-1 min-w-[260px]" : ""}>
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
            when={topGroups().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-2">
                {t("dashboard.groupsEmpty")}
              </Text>
            }
          >
            <View class="gap-2">
              <Each of={topGroups()} key={(g) => g.name}>
                {(g) => (
                  <Button
                    onPress={() => activeTab.set("proxies")}
                    class="min-h-[48px] flex-row items-center justify-between gap-2 rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5 hover:bg-accent active:bg-accent transition-colors duration-150"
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

        <Card class={platform.desktop ? "flex-1 min-w-[260px]" : ""}>
          <SectionHeader
            title={t("dashboard.overridesGlance")}
            right={
              <ActionButton
                label={t("dashboard.manageOverrides")}
                variant="ghost"
                size="sm"
                onPress={() => activeTab.set("profiles")}
              />
            }
          />
          <If
            when={enabledOverrides().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-2">
                {t("dashboard.overridesEmpty")}
              </Text>
            }
          >
            <View class="gap-2">
              <Each of={enabledOverrides()} key={(o) => o.id}>
                {(o) => (
                  <View class="flex-row items-center justify-between rounded-(--radius) border border-border bg-surface-elevated px-3 py-2">
                    <View class="flex-1 gap-0.5">
                      <Text class="text-xs font-semibold text-foreground">{o().name}</Text>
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
  );
}