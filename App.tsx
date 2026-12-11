import { cleanup, computed, effect, mount, platform, signal, Text, View } from "nsh";
import { Button, TitleBar } from "nsh/base";
import { Application, isAvailable as desktopAvailable, Tray, Window } from "nsh/desktop";
import { api, formatSpeed } from "./src/api/native";
import {
  GLASS_CLEAR_STYLE,
  GLASS_INTERACTIVE_STYLE,
  GLASS_REGULAR_STYLE,
  ToastBanner,
} from "./src/components/ui";
import { ConnectionsScreen } from "./src/screens/ConnectionsScreen";
import { DashboardScreen } from "./src/screens/DashboardScreen";
import { ProfilesScreen } from "./src/screens/ProfilesScreen";
import { ProxiesScreen } from "./src/screens/ProxiesScreen";
import { RulesScreen } from "./src/screens/RulesScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { ToolboxScreen } from "./src/screens/ToolboxScreen";
import {
  activeTab,
  busyAction,
  coreStatus,
  refreshConnections,
  refreshProxies,
  refreshRules,
  refreshStatusAndSettings,
  refreshTelemetry,
  switchOutboundMode,
  telemetry,
  toggleCoreRunning,
  toggleSystemProxy,
  traySummaryText,
} from "./src/store/appStore";
import type { OutboundMode, TabId } from "./src/types";

interface NavItem {
  id: TabId;
  label: string;
  symbol: string;
  section: "main" | "tools";
  badge?: () => string | null;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "仪表盘", symbol: "◉", section: "main" },
  { id: "proxies", label: "策略组", symbol: "⇄", section: "main" },
  { id: "profiles", label: "配置与覆写", symbol: "▤", section: "main" },
  {
    id: "connections",
    label: "连接与日志",
    symbol: "⇅",
    section: "main",
    badge: () => {
      const n = telemetry().activeConnections;
      return n > 0 ? String(n) : null;
    },
  },
  { id: "rules", label: "分流规则", symbol: "⎇", section: "tools" },
  { id: "toolbox", label: "网络工具箱", symbol: "✦", section: "tools" },
  { id: "settings", label: "设置", symbol: "⚙", section: "tools" },
];

const MOBILE_PRIMARY_TABS: Array<{ id: TabId | "more"; label: string; symbol: string }> = [
  { id: "dashboard", label: "首页", symbol: "◉" },
  { id: "proxies", label: "策略", symbol: "⇄" },
  { id: "connections", label: "连接", symbol: "⇅" },
  { id: "profiles", label: "配置", symbol: "▤" },
  { id: "more", label: "更多", symbol: "⋯" },
];

const PAGE_TITLES: Record<TabId, string> = {
  dashboard: "仪表盘",
  proxies: "策略组",
  profiles: "配置与覆写",
  connections: "连接与日志",
  rules: "分流规则",
  toolbox: "网络工具箱",
  settings: "设置",
};

function ScreenContent() {
  return (
    <View class="flex-1">
      <If when={activeTab() === "dashboard"}>
        <DashboardScreen />
      </If>
      <If when={activeTab() === "proxies"}>
        <ProxiesScreen />
      </If>
      <If when={activeTab() === "profiles"}>
        <ProfilesScreen />
      </If>
      <If when={activeTab() === "connections"}>
        <ConnectionsScreen />
      </If>
      <If when={activeTab() === "rules"}>
        <RulesScreen />
      </If>
      <If when={activeTab() === "toolbox"}>
        <ToolboxScreen />
      </If>
      <If when={activeTab() === "settings"}>
        <SettingsScreen />
      </If>
    </View>
  );
}

function SidebarNavRow(props: { item: NavItem }) {
  const selected = () => activeTab() === props.item.id;
  const badgeVal = () => props.item.badge?.() ?? null;
  return (
    <Button
      selected={selected()}
      onPress={() => activeTab.set(props.item.id)}
      style={
        selected()
          ? {
              glassEffect: "regular interactive",
              glassTintColor: "rgba(0, 122, 255, 0.14)",
              backdropFilter: "blur(14px)",
            }
          : undefined
      }
      class={`flex-row items-center justify-between rounded-[11px] px-3 py-2 active:opacity-80 ${
        selected()
          ? "bg-stash-500/14 dark:bg-stash-500/22"
          : "bg-transparent hover:bg-black/[0.045] dark:hover:bg-white/[0.07]"
      }`}
    >
      <View class="flex-row items-center gap-2.5">
        <Text
          class={`text-xs w-4 text-center ${
            selected()
              ? "text-stash-600 dark:text-stash-400"
              : "text-neutral-500 dark:text-neutral-400"
          }`}
        >
          {props.item.symbol}
        </Text>
        <Text
          class={`text-[13px] ${
            selected()
              ? "font-semibold text-stash-600 dark:text-white"
              : "font-medium text-neutral-800 dark:text-neutral-200"
          }`}
        >
          {props.item.label}
        </Text>
      </View>
      <If when={badgeVal()}>
        <View class="rounded-full bg-stash-500/18 px-2 py-0.5">
          <Text class="text-[10px] font-semibold text-stash-600 dark:text-stash-400 tabular-nums">
            {badgeVal()}
          </Text>
        </View>
      </If>
    </Button>
  );
}

function DesktopShell() {
  const mainItems = NAV_ITEMS.filter((i) => i.section === "main");
  const toolItems = NAV_ITEMS.filter((i) => i.section === "tools");

  const nextMode = (): OutboundMode => {
    const cur = coreStatus().mode;
    if (cur === "rule") return "global";
    if (cur === "global") return "direct";
    return "rule";
  };

  return (
    <View
      macos={{
        backdrop: {
          material: "underWindowBackground",
          blending: "behindWindow",
          state: "followsWindowActiveState",
        },
      }}
      class="flex-1 flex-row bg-[#f4f5f7]/80 dark:bg-[#161618]/82"
    >
      {/* macOS 27 Floating Liquid Glass Sidebar */}
      <View class="w-60 p-2.5 pr-1.5">
        <View
          macos={{
            backdrop: {
              material: "sidebar",
              blending: "behindWindow",
              state: "followsWindowActiveState",
            },
          }}
          style={GLASS_REGULAR_STYLE}
          class="flex-1 rounded-[20px] border border-white/60 dark:border-white/[0.12] bg-white/50 dark:bg-white/[0.06] overflow-hidden"
        >
          {/* Traffic-light safe title bar inside floating sidebar */}
          <TitleBar class="h-11 px-3 flex-row items-center justify-end">
            <View
              class={`size-2 rounded-full ${
                coreStatus().running ? "bg-emerald-500" : "bg-neutral-400/70"
              }`}
            />
          </TitleBar>

          {/* Brand Header */}
          <View class="px-4 pb-3 gap-0.5">
            <Text class="text-[17px] font-bold text-neutral-950 dark:text-white">
              Stranger
            </Text>
            <Text class="text-[11px] text-neutral-500 dark:text-neutral-400">
              {coreStatus().running
                ? `PacketTunnel · ${coreStatus().coreVersion ?? "运行中"}`
                : "PacketTunnel · 未启动"}
            </Text>
          </View>

          {/* Grouped macOS Sidebar Sections */}
          <View class="flex-1 px-2.5 gap-4">
            <View class="gap-0.5">
              <Text class="px-3 pb-1 text-[10px] font-semibold uppercase text-neutral-400 dark:text-neutral-500">
                网络
              </Text>
              <Each of={mainItems} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>
            </View>

            <View class="gap-0.5">
              <Text class="px-3 pb-1 text-[10px] font-semibold uppercase text-neutral-400 dark:text-neutral-500">
                工具与偏好
              </Text>
              <Each of={toolItems} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>
            </View>
          </View>

          {/* Bottom Liquid Glass Telemetry Capsule */}
          <View class="p-2.5">
            <View
              style={GLASS_CLEAR_STYLE}
              class="rounded-[14px] border border-black/[0.06] dark:border-white/[0.1] bg-white/55 dark:bg-black/25 px-3 py-2.5 gap-1"
            >
              <View class="flex-row items-center justify-between">
                <Text class="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  实时吞吐
                </Text>
                <Text class="text-[10px] font-semibold text-neutral-400 tabular-nums">
                  {telemetry().activeConnections} 连接
                </Text>
              </View>
              <View class="flex-row items-center justify-between">
                <Text class="text-xs font-semibold text-stash-600 dark:text-stash-400 tabular-nums">
                  ↓ {formatSpeed(telemetry().down)}
                </Text>
                <Text class="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  ↑ {formatSpeed(telemetry().up)}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </View>

      {/* Main Content Column with Floating Liquid Glass Toolbar */}
      <View class="flex-1">
        <TitleBar class="h-14 px-5 flex-row items-center justify-between">
          <Text class="text-[16px] font-semibold text-neutral-950 dark:text-white">
            {PAGE_TITLES[activeTab()]}
          </Text>

          {/* Floating Liquid Glass Toolbar Capsule (macOS 27 style) */}
          <View
            style={GLASS_REGULAR_STYLE}
            class="flex-row items-center gap-1.5 rounded-full border border-white/60 dark:border-white/[0.14] bg-white/60 dark:bg-white/[0.08] p-1"
          >
            <Button
              onPress={() => void switchOutboundMode(nextMode())}
              style={GLASS_INTERACTIVE_STYLE}
              class="rounded-full px-3 py-1 bg-black/[0.04] dark:bg-white/[0.08] active:opacity-75"
            >
              <Text class="text-xs font-semibold text-neutral-800 dark:text-neutral-100">
                {coreStatus().mode === "global"
                  ? "全局模式"
                  : coreStatus().mode === "direct"
                    ? "直连模式"
                    : "规则模式"}
              </Text>
            </Button>

            <Button
              disabled={busyAction() === "start" || busyAction() === "stop"}
              onPress={() => void toggleCoreRunning()}
              style={{
                glassEffect: "regular interactive",
                glassTintColor: coreStatus().running ? "#34c759" : "#007aff",
                backdropFilter: "blur(16px)",
              }}
              class={`flex-row items-center gap-1.5 rounded-full px-3.5 py-1 active:opacity-80 ${
                coreStatus().running ? "bg-emerald-500/90" : "bg-stash-500/90"
              }`}
            >
              <View class="size-1.5 rounded-full bg-white" />
              <Text class="text-xs font-semibold text-white">
                {coreStatus().running ? "运行中" : "启动"}
              </Text>
            </Button>
          </View>
        </TitleBar>

        <ScreenContent />
      </View>
    </View>
  );
}

function MobileShell() {
  const showMoreMenu = signal(false);

  const isMoreTab = computed(
    () =>
      activeTab() === "rules" ||
      activeTab() === "toolbox" ||
      activeTab() === "settings",
  );

  return (
    <View
      class="flex-1 bg-[#f2f2f7] dark:bg-[#0d0d0f]"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      {/* iOS 27 Translucent Glass Header */}
      <View
        style={GLASS_REGULAR_STYLE}
        class="h-12 px-4 border-b border-black/[0.06] dark:border-white/[0.08] bg-white/70 dark:bg-neutral-900/70 flex-row items-center justify-between"
      >
        <Text class="text-[17px] font-bold text-neutral-950 dark:text-white">
          {PAGE_TITLES[activeTab()]}
        </Text>
        <Button
          onPress={() => void toggleCoreRunning()}
          style={{
            glassEffect: "regular interactive",
            glassTintColor: coreStatus().running ? "#34c759" : undefined,
            backdropFilter: "blur(14px)",
          }}
          class={`flex-row items-center gap-1.5 rounded-full px-3 py-1 border ${
            coreStatus().running
              ? "bg-emerald-500/18 border-emerald-500/30"
              : "bg-black/[0.05] dark:bg-white/[0.08] border-black/[0.07] dark:border-white/[0.1]"
          }`}
        >
          <View
            class={`size-1.5 rounded-full ${
              coreStatus().running ? "bg-emerald-500" : "bg-neutral-400"
            }`}
          />
          <Text
            class={`text-xs font-semibold ${
              coreStatus().running
                ? "text-emerald-700 dark:text-emerald-300"
                : "text-neutral-600 dark:text-neutral-300"
            }`}
          >
            {coreStatus().running ? "已连接" : "未连接"}
          </Text>
        </Button>
      </View>

      {/* Secondary Glass Pill Switcher for More Section */}
      <If when={isMoreTab() || showMoreMenu()}>
        <View class="px-4 pt-2.5 pb-1">
          <View
            style={GLASS_CLEAR_STYLE}
            class="flex-row items-center gap-1 rounded-full bg-black/[0.055] dark:bg-white/[0.08] p-1"
          >
            <Each
              of={[
                { id: "rules" as TabId, label: "分流规则" },
                { id: "toolbox" as TabId, label: "网络工具箱" },
                { id: "settings" as TabId, label: "设置" },
              ]}
              key={(x) => x.id}
            >
              {(sub) => {
                const sel = () => activeTab() === sub().id;
                return (
                  <Button
                    selected={sel()}
                    onPress={() => {
                      activeTab.set(sub().id);
                      showMoreMenu.set(false);
                    }}
                    style={sel() ? GLASS_REGULAR_STYLE : undefined}
                    class={`flex-1 items-center rounded-full py-1.5 ${
                      sel() ? "bg-white/90 dark:bg-white/[0.18]" : "bg-transparent"
                    }`}
                  >
                    <Text
                      class={`text-xs font-semibold ${
                        sel()
                          ? "text-neutral-950 dark:text-white"
                          : "text-neutral-600 dark:text-neutral-400"
                      }`}
                    >
                      {sub().label}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </View>
        </View>
      </If>

      {/* Screen Content */}
      <ScreenContent />

      {/* iOS 27 Floating Liquid Glass Capsule Tab Bar */}
      <View class="px-4 pt-1.5 pb-2">
        <View
          style={GLASS_REGULAR_STYLE}
          class="flex-row rounded-full border border-white/60 dark:border-white/[0.14] bg-white/72 dark:bg-neutral-900/72 p-1.5 gap-1"
        >
          <Each of={MOBILE_PRIMARY_TABS} key={(t) => t.id}>
            {(tab) => {
              const active = () =>
                tab().id === "more" ? isMoreTab() : activeTab() === tab().id;
              return (
                <Button
                  selected={active()}
                  onPress={() => {
                    const id = tab().id;
                    if (id === "more") {
                      if (!isMoreTab()) activeTab.set("rules");
                      else showMoreMenu.update((v) => !v);
                    } else {
                      showMoreMenu.set(false);
                      activeTab.set(id);
                    }
                  }}
                  style={
                    active()
                      ? {
                          glassEffect: "regular interactive",
                          glassTintColor: "rgba(0, 122, 255, 0.14)",
                          backdropFilter: "blur(14px)",
                        }
                      : undefined
                  }
                  class={`flex-1 items-center justify-center py-1.5 rounded-full active:opacity-75 ${
                    active() ? "bg-stash-500/14 dark:bg-stash-500/24" : "bg-transparent"
                  }`}
                >
                  <Text
                    class={`text-xs ${
                      active()
                        ? "text-stash-600 dark:text-stash-400"
                        : "text-neutral-500 dark:text-neutral-400"
                    }`}
                  >
                    {tab().symbol}
                  </Text>
                  <Text
                    class={`text-[10px] font-semibold ${
                      active()
                        ? "text-stash-600 dark:text-stash-400"
                        : "text-neutral-500 dark:text-neutral-400"
                    }`}
                  >
                    {tab().label}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </View>
    </View>
  );
}

function StrangerApp() {
  effect(() => {
    void refreshStatusAndSettings().then(() => {
      if (coreStatus().running) {
        void Promise.all([refreshProxies(), refreshRules(), refreshConnections()]);
      }
    });

    const timer = setInterval(() => {
      void refreshTelemetry();
      const tab = activeTab();
      if (coreStatus().running && tab === "connections") {
        void refreshConnections();
      }
    }, 1500);

    cleanup(() => clearInterval(timer));
  });

  effect(() => {
    const tab = activeTab();
    if (!coreStatus().running) return;
    if (tab === "proxies") void refreshProxies();
    if (tab === "connections") void refreshConnections();
    if (tab === "rules") void refreshRules();
  });

  const trayKey = computed(() => {
    const st = coreStatus();
    return `${st.running}|${st.mode}|${st.systemProxyEnabled}`;
  });

  effect(() => {
    if (!desktopAvailable || platform.os !== "macos") return;
    trayKey();
    const st = coreStatus();
    Tray.set({
      tooltip: "Stranger Proxy",
      title: [{ text: `Stranger · ${traySummaryText()}` }],
      menu: [
        {
          label: st.running ? "停止代理核心" : "启动代理核心",
          onSelect: () => void toggleCoreRunning(),
        },
        { type: "separator" },
        {
          label: "规则模式 (Rule)",
          checked: st.mode === "rule",
          onSelect: () => void switchOutboundMode("rule"),
        },
        {
          label: "全局模式 (Global)",
          checked: st.mode === "global",
          onSelect: () => void switchOutboundMode("global"),
        },
        {
          label: "直连模式 (Direct)",
          checked: st.mode === "direct",
          onSelect: () => void switchOutboundMode("direct"),
        },
        { type: "separator" },
        {
          label: "同时开启系统代理",
          checked: st.systemProxyEnabled,
          onSelect: () => void toggleSystemProxy(!st.systemProxyEnabled),
        },
        { type: "separator" },
        { label: "退出 Stranger", role: "quit" },
      ],
    });
  });

  if (desktopAvailable && platform.os === "macos") {
    Application.on("quit", () => {
      if (coreStatus().systemProxyEnabled) {
        return api.setSystemProxy(false).then(() => undefined).catch(() => undefined);
      }
    });
  }

  return (
    <View class="flex-1">
      <If when={platform.desktop} else={<MobileShell />}>
        <DesktopShell />
      </If>
      <ToastBanner />
    </View>
  );
}

mount(() => (
  <Window
    id="main"
    title="Stranger"
    titleBar={{ style: "hidden", height: 52 }}
    transparent
    backdrop="window"
    defaultSize={{ width: 1120, height: 740 }}
    minSize={{ width: 840, height: 580 }}
  >
    <StrangerApp />
  </Window>
));