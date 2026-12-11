import { computed, platform, Scroll, Text, View } from "nsh";
import { Button, Progress } from "nsh/base";
import { Area, Grid, Line, Plot } from "nsh/base/plot";
import {
  extractProxyGroups,
  formatBytes,
  formatExpireDate,
  formatSpeed,
} from "../api/native";
import {
  ActionButton,
  Card,
  MetricTile,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  ToggleRow,
} from "../components/ui";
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
    <Scroll class="flex-1" contentClass="p-4 md:p-6 gap-4 pb-10">
      {/* macOS 27 Liquid Glass Hero Control Card */}
      <Card glass class="p-5 gap-4">
        <View class="flex-row items-center justify-between gap-3 flex-wrap">
          <View class="flex-1 gap-1">
            <View class="flex-row items-center gap-2 flex-wrap">
              <Text class="text-xl font-bold text-neutral-950 dark:text-white">
                {coreStatus().running ? "已接管网络" : "未启动"}
              </Text>
              <StatusPill
                label={
                  coreStatus().running
                    ? coreStatus().coreVersion
                      ? `mihomo ${coreStatus().coreVersion}`
                      : "隧道运行中"
                    : coreStatus().controllerMode === "remote"
                      ? "远程未连接"
                      : "已停止"
                }
                tone={coreStatus().running ? "emerald" : "slate"}
              />
              <If when={coreStatus().running && coreStatus().controllerMode === "local"}>
                <StatusPill label="PacketTunnel TUN" tone="blue" />
              </If>
              <If when={isMac && coreStatus().systemProxyEnabled && coreStatus().running}>
                <StatusPill label="系统代理" tone="blue" />
              </If>
            </View>
            <Text class="text-xs text-slate-500 dark:text-slate-400">
              当前配置：{activeProfile()?.name ?? "未选择配置"} · 扩展状态：{coreStatus().vpnStatus}
            </Text>
          </View>

          <Button
            disabled={busyAction() === "start" || busyAction() === "stop"}
            onPress={() => toggleCoreRunning()}
            style={{
              glassEffect: "regular interactive",
              glassTintColor: coreStatus().running ? "#ff3b30" : "#007aff",
              backdropFilter: "blur(18px)",
            }}
            class={`rounded-full px-6 py-2.5 items-center justify-center active:opacity-80 ${
              coreStatus().running ? "bg-rose-500/90" : "bg-stash-500/90"
            }`}
          >
            <Text class="text-sm font-bold text-white">
              {busyAction() === "start"
                ? "启动中…"
                : busyAction() === "stop"
                  ? "停止中…"
                  : coreStatus().running
                    ? "停止"
                    : "启动"}
            </Text>
          </Button>
        </View>

        {/* Outbound Mode Selector */}
        <View class="gap-1.5">
          <Text class="text-xs font-semibold text-slate-500 dark:text-slate-400">出站模式</Text>
          <SegmentedControl<OutboundMode>
            options={[
              { value: "rule", label: "规则分流 (Rule)" },
              { value: "global", label: "全局代理 (Global)" },
              { value: "direct", label: "全局直连 (Direct)" },
            ]}
            value={() => coreStatus().mode}
            onChange={(m) => switchOutboundMode(m)}
          />
        </View>

        {/* Subscription quota bar if available */}
        <If when={activeProfile()?.subscriptionInfo}>
          {(info) => {
            const used = () => info().upload + info().download;
            const total = () => info().total;
            const pct = () => subUsagePct() ?? 0;
            return (
              <View class="rounded-xl bg-black/[0.035] dark:bg-white/[0.06] p-3 gap-2">
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    订阅流量：{formatBytes(used())} / {formatBytes(total())}
                  </Text>
                  <Text class="text-xs text-slate-500 dark:text-slate-400">
                    到期：{formatExpireDate(info().expire)}
                  </Text>
                </View>
                <Progress
                  value={pct()}
                  trackClass="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
                  indicatorClass="h-full rounded-full bg-stash-500"
                />
              </View>
            );
          }}
        </If>
      </Card>

      {/* 4 Key Telemetry Tiles */}
      <View class="flex-row flex-wrap gap-3">
        <MetricTile
          label="实时下载"
          value={formatSpeed(telemetry().down)}
          sub={`上传 ${formatSpeed(telemetry().up)}`}
          accent="bg-stash-500"
        />
        <MetricTile
          label="累计流量"
          value={formatBytes(telemetry().downTotal + telemetry().upTotal)}
          sub={`↓ ${formatBytes(telemetry().downTotal)}  ↑ ${formatBytes(telemetry().upTotal)}`}
          accent="bg-emerald-500"
        />
        <MetricTile
          label="活跃连接"
          value={String(telemetry().activeConnections)}
          sub={`端口 :${appSettings().mixedPort}`}
          accent="bg-amber-500"
        />
        <MetricTile
          label="内核内存"
          value={formatBytes(telemetry().memory)}
          sub={`Tunnel · ${coreStatus().vpnStatus}`}
          accent="bg-violet-500"
        />
      </View>

      {/* Live Traffic Speed Plot */}
      <Card>
        <SectionHeader
          title="实时网络吞吐"
          subtitle="下行 (靛蓝) 与上行 (翠绿) 速率趋势 · 单位 KB/s"
          right={
            <View class="flex-row items-center gap-3">
              <Text class="text-xs font-semibold text-stash-600 dark:text-stash-400 tabular-nums">
                ↓ {formatSpeed(telemetry().down)}
              </Text>
              <Text class="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                ↑ {formatSpeed(telemetry().up)}
              </Text>
            </View>
          }
        />
        <Plot
          data={chartData()}
          x="idx"
          y="downKb"
          yScale={{ type: "linear", domain: [0, maxChartY()] }}
          accessibilityLabel="实时上下行速率图"
          class="h-36 w-full"
        >
          <Grid
            y={[0, Math.round(maxChartY() / 2), maxChartY()]}
            class="stroke-black/[0.08] dark:stroke-white/[0.1]"
          />
          <Area y1="downKb" class="fill-stash-500/20" />
          <Line y="downKb" class="stroke-stash-500 stroke-2" />
          <Line y="upKb" class="stroke-emerald-500 stroke-2" />
        </Plot>
      </Card>

      {/* Unified Apple Network Extension Card (macOS & iOS consistent with Stash) */}
      <Card>
        <SectionHeader
          title="Apple 网络扩展 (PacketTunnel)"
          subtitle="macOS 与 iPhone 统一采用 NEPacketTunnelProvider + LibMihomo.xcframework 全流量 TUN 接管"
          right={
            <StatusPill
              label={coreStatus().vpnStatus}
              tone={coreStatus().running ? "emerald" : "slate"}
            />
          }
        />
        <View class="gap-1">
          <ToggleRow
            title="按需连接 (VPN On Demand)"
            description="切换 Wi-Fi / 以太网 / 蜂窝网络时自动保持 Stranger 隧道在线"
            checked={appSettings().vpnOnDemand}
            onChange={(checked) => updateAppSettings({ vpnOnDemand: checked })}
          />
          <If when={isMac}>
            <ToggleRow
              title="同时设置 macOS 系统代理（可选）"
              description={`除 PacketTunnel TUN 接管外，同步将系统 HTTP/SOCKS 指向 127.0.0.1:${appSettings().mixedPort}`}
              checked={coreStatus().systemProxyEnabled}
              onChange={(checked) => toggleSystemProxy(checked)}
            />
          </If>
        </View>
      </Card>

      {/* Active Policy Groups & Overrides Quick Glance */}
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
              <Text class="text-xs text-slate-500 dark:text-slate-400 py-3">
                启动 PacketTunnel 扩展后将在此展示当前策略组与选中节点。
              </Text>
            }
          >
            <View class="gap-2">
              <Each of={topGroups()} key={(g) => g.name}>
                {(g) => (
                  <Button
                    onPress={() => activeTab.set("proxies")}
                    class="flex-row items-center justify-between rounded-xl bg-black/[0.035] dark:bg-white/[0.06] px-3 py-2.5 active:opacity-75"
                  >
                    <View class="gap-0.5">
                      <Text class="text-xs font-bold text-slate-800 dark:text-slate-100">
                        {g().name}
                      </Text>
                      <Text class="text-[11px] text-slate-500 dark:text-slate-400">
                        {g().type} · {g().all.length} 个节点
                      </Text>
                    </View>
                    <StatusPill label={g().now || "-"} tone="blue" />
                  </Button>
                )}
              </Each>
            </View>
          </If>
        </Card>

        <Card class="flex-1 min-w-[260px]">
          <SectionHeader
            title="已启用覆写 (Overrides)"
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
              <Text class="text-xs text-slate-500 dark:text-slate-400 py-3">
                当前未开启覆写规则。可在「配置 → 覆写」中按需叠加自定义分流或 DNS。
              </Text>
            }
          >
            <View class="gap-2">
              <Each of={enabledOverrides()} key={(o) => o.id}>
                {(o) => (
                  <View class="flex-row items-center justify-between rounded-xl bg-black/[0.035] dark:bg-white/[0.06] px-3 py-2">
                    <View class="flex-1 gap-0.5">
                      <Text class="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {o().name}
                      </Text>
                      <Text class="text-[11px] text-slate-500 dark:text-slate-400">
                        {o().description || "自定义 YAML 覆写"}
                      </Text>
                    </View>
                    <StatusPill label="生效中" tone="emerald" />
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