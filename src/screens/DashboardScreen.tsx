import { computed, platform, Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Area, Grid, Line, Plot, PlotAxis } from "nsh/base/plot";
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
  switchOutboundMode,
  telemetry,
  toggleCoreRunning,
  toggleSystemProxy,
  updateAppSettings,
} from "../store/appStore";
import type { OutboundMode } from "../types";
import {
  ActionButton,
  Card,
  Divider,
  Icon,
  MetricTile,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  ToggleRow,
} from "../ui";

export function DashboardScreen() {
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

  const isMac = platform.os === "macos";

  return (
    <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
      {/* Focused Hero Status Card (single focal point; no duplicated desktop mode switcher) */}
      <Card class="p-5 gap-4">
        <View class="flex-row items-center justify-between gap-4 flex-wrap">
          <View class="flex-1 gap-1.5">
            <View class="flex-row items-center gap-2.5 flex-wrap">
              <Text class="text-lg font-bold text-foreground">
                {coreStatus().running ? "已接管系统网络" : "代理未启动"}
              </Text>
              <StatusPill
                label={
                  coreStatus().running
                    ? coreStatus().coreVersion
                      ? `mihomo ${coreStatus().coreVersion}`
                      : "隧道运行中"
                    : formatVpnStatus(coreStatus().vpnStatus)
                }
                tone={coreStatus().running ? "success" : "neutral"}
              />
              <If when={isMac && coreStatus().systemProxyEnabled && coreStatus().running}>
                <StatusPill label="系统代理" tone="primary" />
              </If>
            </View>
            <Text class="text-xs text-muted-foreground">
              当前配置：{activeProfile()?.name ?? "未选择配置"} · 控制器：{coreStatus().controllerUrl}
            </Text>
          </View>

          <ActionButton
            label={coreStatus().running ? "停止代理" : "启动代理"}
            icon={coreStatus().running ? "stop" : "play"}
            variant={coreStatus().running ? "danger" : "primary"}
            busy={busyAction() === "start" || busyAction() === "stop"}
            onPress={() => void toggleCoreRunning()}
          />
        </View>

        {/* On iPhone (no desktop toolbar), keep Outbound Mode right inside the Hero */}
        <If when={!platform.desktop}>
          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">出站模式</Text>
            <SegmentedControl<OutboundMode>
              options={[
                { value: "rule", label: "规则分流" },
                { value: "global", label: "全局代理" },
                { value: "direct", label: "全局直连" },
              ]}
              value={() => coreStatus().mode}
              onChange={(m) => void switchOutboundMode(m)}
            />
          </View>
        </If>

        {/* Subscription traffic bar when available */}
        <If when={activeProfile()?.subscriptionInfo}>
          {(info) => {
            const used = () => info().upload + info().download;
            const total = () => info().total;
            const pct = () => subUsagePct() ?? 0;
            return (
              <View class="rounded-(--radius) bg-surface-elevated border border-border p-3 gap-2">
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs font-medium text-foreground tabular-nums">
                    订阅已用 {formatBytes(used())} / {formatBytes(total())}
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    到期 {formatExpireDate(info().expire)}
                  </Text>
                </View>
                <ProgressBar value={pct()} accessibilityLabel="订阅流量使用进度" />
              </View>
            );
          }}
        </If>
      </Card>

      {/* 4 Clean Telemetry Tiles (monochrome SVG icons, no decorative status colors) */}
      <View class="flex-row flex-wrap gap-3">
        <MetricTile
          label="实时下载"
          value={formatSpeed(telemetry().down)}
          sub={`上传 ${formatSpeed(telemetry().up)}`}
          icon="arrowDown"
        />
        <MetricTile
          label="累计流量"
          value={formatBytes(telemetry().downTotal + telemetry().upTotal)}
          sub={`下行 ${formatBytes(telemetry().downTotal)} · 上行 ${formatBytes(telemetry().upTotal)}`}
          icon="activity"
        />
        <MetricTile
          label="活跃连接"
          value={String(telemetry().activeConnections)}
          sub={`监听端口 :${appSettings().mixedPort}`}
          icon="network"
        />
        <MetricTile
          label="内核内存"
          value={formatBytes(telemetry().memory)}
          sub={formatVpnStatus(coreStatus().vpnStatus)}
          icon="shield"
        />
      </View>

      {/* Real-time Throughput Plot */}
      <Card>
        <SectionHeader
          title="实时网络吞吐"
          subtitle="下行与上行实时速率趋势（KB/s）"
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
            accessibilityLabel="实时上下行速率图"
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

      {/* Unified Apple Network Extension Controls */}
      <Card>
        <SectionHeader
          title="Apple 网络扩展 (PacketTunnel)"
          subtitle="通过 NEPacketTunnelProvider 与 LibMihomo.xcframework 实现全系统 TUN 接管"
          right={
            <StatusPill
              label={formatVpnStatus(coreStatus().vpnStatus)}
              tone={coreStatus().running ? "success" : "neutral"}
            />
          }
        />
        <ToggleRow
          title="按需连接 (VPN On Demand)"
          description="切换 Wi-Fi、以太网或蜂窝网络时自动保持 Stranger 隧道在线"
          checked={appSettings().vpnOnDemand}
          onChange={(checked) => void updateAppSettings({ vpnOnDemand: checked })}
        />
        <If when={isMac}>
          <Divider />
          <ToggleRow
            title="同时设置 macOS 系统代理"
            description={`同步将系统 HTTP/SOCKS 代理指向 127.0.0.1:${appSettings().mixedPort}`}
            checked={coreStatus().systemProxyEnabled}
            onChange={(checked) => void toggleSystemProxy(checked)}
          />
        </If>
      </Card>

      {/* Policy Groups & Overrides Quick Glance */}
      <View class="flex-row flex-wrap gap-4">
        <Card class="flex-1 min-w-[260px]">
          <SectionHeader
            title="策略组快览"
            right={
              <ActionButton
                label="全部策略"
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
                启动代理后将在此展示当前策略组与选中节点。
              </Text>
            }
          >
            <View class="gap-2">
              <Each of={topGroups()} key={(g) => g.name}>
                {(g) => (
                  <Button
                    onPress={() => activeTab.set("proxies")}
                    class="flex-row items-center justify-between rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5 hover:bg-accent transition-colors duration-150"
                  >
                    <View class="gap-0.5">
                      <Text class="text-xs font-semibold text-foreground">{g().name}</Text>
                      <Text class="text-[11px] text-muted-foreground">
                        {g().type} · {g().all.length} 个节点
                      </Text>
                    </View>
                    <StatusPill label={g().now || "-"} tone="primary" />
                  </Button>
                )}
              </Each>
            </View>
          </If>
        </Card>

        <Card class="flex-1 min-w-[260px]">
          <SectionHeader
            title="已启用覆写"
            right={
              <ActionButton
                label="管理覆写"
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
                当前未开启覆写规则。可在「配置与覆写」中按需叠加自定义分流或 DNS。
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
                        {o().description || "自定义 YAML 覆写"}
                      </Text>
                    </View>
                    <StatusPill label="生效中" tone="success" />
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