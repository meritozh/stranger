import { cleanup, computed, effect, mount, platform, signal, Text, View } from "nsh";
import { Button, Tab, Tabs, TitleBar } from "nsh/base";
import { Application, isAvailable as desktopAvailable, Tray, Window } from "nsh/desktop";
import { api, formatSpeed } from "./src/api/native";
import {
  GLASS_INTERACTIVE_STYLE,
  GLASS_REGULAR_STYLE,
  SegmentedControl,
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
  profiles,
  refreshConnections,
  refreshProxies,
  refreshRules,
  refreshStatusAndSettings,
  refreshTelemetry,
  rules,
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
  section: "top" | "library" | "tools";
  count?: () => number | null;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "仪表盘", symbol: "◉", section: "top" },
  { id: "proxies", label: "策略组", symbol: "⇄", section: "top" },
  {
    id: "profiles",
    label: "配置与覆写",
    symbol: "▤",
    section: "library",
    count: () => profiles().length || null,
  },
  {
    id: "connections",
    label: "连接与日志",
    symbol: "⇅",
    section: "library",
    count: () => telemetry().activeConnections || null,
  },
  {
    id: "rules",
    label: "分流规则",
    symbol: "⎇",
    section: "library",
    count: () => rules().length || null,
  },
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

/**
 * Native macOS sidebar row (Apple HIG / Shortcuts style):
 * Selected = solid Apple system blue pill + white icon/text/count.
 * Unselected = blue accent icon + primary label + muted right count.
 */
function SidebarNavRow(props: { item: NavItem }) {
  const selected = () => activeTab() === props.item.id;
  const countVal = () => props.item.count?.() ?? null;
  return (
    <Button
      selected={selected()}
      onPress={() => activeTab.set(props.item.id)}
      class={`h-[30px] flex-row items-center justify-between rounded-[8px] px-2.5 ${
        selected()
          ? "bg-[#007aff]"
          : "bg-transparent hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
      }`}
    >
      <View class="flex-row items-center gap-2">
        <Text
          class={`text-[13px] w-4 text-center ${
            selected() ? "text-white" : "text-[#007aff] dark:text-[#0a84ff]"
          }`}
        >
          {props.item.symbol}
        </Text>
        <Text
          class={`text-[13px] ${
            selected()
              ? "font-medium text-white"
              : "font-normal text-[#1d1d1f] dark:text-white/90"
          }`}
        >
          {props.item.label}
        </Text>
      </View>
      <If when={countVal() !== null}>
        <Text
          class={`text-xs tabular-nums ${
            selected() ? "text-white/90 font-medium" : "text-black/40 dark:text-white/40"
          }`}
        >
          {String(countVal())}
        </Text>
      </If>
    </Button>
  );
}

function DesktopShell() {
  const sidebarOpen = signal(true);
  const topItems = NAV_ITEMS.filter((i) => i.section === "top");
  const libraryItems = NAV_ITEMS.filter((i) => i.section === "library");
  const toolItems = NAV_ITEMS.filter((i) => i.section === "tools");

  return (
    <View class="flex-1 flex-row">
      {/* Native macOS Edge-to-Edge Translucent Sidebar (NSVisualEffectMaterial.sidebar) */}
      <If when={sidebarOpen()}>
        <View
          macos={{
            backdrop: {
              material: "sidebar",
              blending: "behindWindow",
              state: "followsWindowActiveState",
            },
          }}
          class="w-[228px] border-r border-black/[0.08] dark:border-white/[0.08]"
        >
          {/* Sidebar TitleBar: traffic lights on left, circular Liquid Glass icon controls on right */}
          <TitleBar class="h-[52px] px-3 flex-row items-center justify-end gap-1.5">
            <Button
              accessibilityLabel="切换侧边栏"
              onPress={() => sidebarOpen.set(false)}
              style={GLASS_INTERACTIVE_STYLE}
              class="size-8 rounded-full items-center justify-center"
            >
              <Text class="text-[13px] text-[#1d1d1f] dark:text-white/90">◧</Text>
            </Button>
          </TitleBar>

          {/* Navigation Sections (matching macOS Shortcuts / Finder rhythm) */}
          <View class="flex-1 px-2.5 pt-1 gap-0.5">
            <Each of={topItems} key={(item) => item.id}>
              {(item) => <SidebarNavRow item={item()} />}
            </Each>

            <Text class="px-2.5 pt-4 pb-1 text-[11px] font-semibold text-black/45 dark:text-white/45">
              资源库
            </Text>
            <Each of={libraryItems} key={(item) => item.id}>
              {(item) => <SidebarNavRow item={item()} />}
            </Each>

            <Text class="px-2.5 pt-4 pb-1 text-[11px] font-semibold text-black/45 dark:text-white/45">
              工具与偏好
            </Text>
            <Each of={toolItems} key={(item) => item.id}>
              {(item) => <SidebarNavRow item={item()} />}
            </Each>
          </View>

          {/* Quiet native footer status line */}
          <View class="px-4 py-3 border-t border-black/[0.06] dark:border-white/[0.07] gap-1">
            <View class="flex-row items-center justify-between">
              <View class="flex-row items-center gap-1.5">
                <View
                  class={`size-1.5 rounded-full ${
                    coreStatus().running ? "bg-[#34c759]" : "bg-black/30 dark:bg-white/30"
                  }`}
                />
                <Text class="text-[11px] font-medium text-black/60 dark:text-white/60">
                  {coreStatus().running ? "PacketTunnel" : "未启动"}
                </Text>
              </View>
              <Text class="text-[11px] text-black/45 dark:text-white/45 tabular-nums">
                {coreStatus().coreVersion ?? "mihomo"}
              </Text>
            </View>
            <View class="flex-row items-center justify-between">
              <Text class="text-[11px] font-medium text-[#007aff] dark:text-[#0a84ff] tabular-nums">
                ↓ {formatSpeed(telemetry().down)}
              </Text>
              <Text class="text-[11px] font-medium text-[#34c759] tabular-nums">
                ↑ {formatSpeed(telemetry().up)}
              </Text>
            </View>
          </View>
        </View>
      </If>

      {/* Crisp Opaque macOS Content Area + Floating Liquid Glass Toolbar */}
      <View class="flex-1 bg-white dark:bg-[#1e1e1e]">
        <TitleBar class="h-[52px] px-5 flex-row items-center justify-between gap-3">
          <View class="flex-row items-center gap-2.5">
            <If when={!sidebarOpen()}>
              <Button
                accessibilityLabel="展开侧边栏"
                onPress={() => sidebarOpen.set(true)}
                style={GLASS_INTERACTIVE_STYLE}
                class="size-8 rounded-full items-center justify-center"
              >
                <Text class="text-[13px] text-[#1d1d1f] dark:text-white/90">◧</Text>
              </Button>
            </If>
            <Text class="text-[15px] font-bold text-[#1d1d1f] dark:text-white">
              {PAGE_TITLES[activeTab()]}
            </Text>
          </View>

          {/* Independent Liquid Glass Toolbar Controls (Apple HIG macOS 27) */}
          <View class="flex-row items-center gap-2.5">
            <View class="w-[186px]">
              <SegmentedControl<OutboundMode>
                compact
                options={[
                  { value: "rule", label: "规则" },
                  { value: "global", label: "全局" },
                  { value: "direct", label: "直连" },
                ]}
                value={() => coreStatus().mode}
                onChange={(m) => void switchOutboundMode(m)}
              />
            </View>

            <Button
              disabled={busyAction() === "start" || busyAction() === "stop"}
              onPress={() => void toggleCoreRunning()}
              style={{
                glassEffect: "regular interactive",
                glassTintColor: coreStatus().running ? "#34c759" : "#007aff",
                backdropFilter: "blur(20px)",
              }}
              class="h-8 px-4 rounded-full flex-row items-center justify-center gap-1.5 disabled:opacity-45"
            >
              <View class="size-1.5 rounded-full bg-white" />
              <Text class="text-xs font-semibold text-white">
                {busyAction() === "start"
                  ? "启动中…"
                  : busyAction() === "stop"
                    ? "停止中…"
                    : coreStatus().running
                      ? "运行中"
                      : "启动"}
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
      class="flex-1 bg-white dark:bg-[#1c1c1e]"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      {/* iOS Top Navigation Header */}
      <View class="h-12 px-4 flex-row items-center justify-between">
        <Text class="text-[20px] font-bold text-[#1d1d1f] dark:text-white">
          {PAGE_TITLES[activeTab()]}
        </Text>
        <Button
          onPress={() => void toggleCoreRunning()}
          style={{
            glassEffect: "regular interactive",
            glassTintColor: coreStatus().running ? "#34c759" : undefined,
            backdropFilter: "blur(20px)",
          }}
          class="h-8 px-3.5 rounded-full flex-row items-center gap-1.5"
        >
          <View
            class={`size-1.5 rounded-full ${
              coreStatus().running ? "bg-white" : "bg-black/40 dark:bg-white/40"
            }`}
          />
          <Text
            class={`text-xs font-semibold ${
              coreStatus().running
                ? "text-white"
                : "text-[#1d1d1f] dark:text-white/90"
            }`}
          >
            {coreStatus().running ? "已连接" : "未连接"}
          </Text>
        </Button>
      </View>

      {/* Secondary Liquid Glass Segmented Switcher for More Section */}
      <If when={isMoreTab() || showMoreMenu()}>
        <View class="px-4 pb-2">
          <SegmentedControl<TabId>
            compact
            options={[
              { value: "rules", label: "分流规则" },
              { value: "toolbox", label: "网络工具箱" },
              { value: "settings", label: "设置" },
            ]}
            value={() => (isMoreTab() ? activeTab() : "rules")}
            onChange={(id) => {
              activeTab.set(id);
              showMoreMenu.set(false);
            }}
          />
        </View>
      </If>

      {/* Screen Content */}
      <ScreenContent />

      {/* iOS 27 Floating Liquid Glass Tab Bar (pure NSGlassEffectView / UIGlassEffect) */}
      <View class="px-4 pt-1 pb-2">
        <Tabs
          orientation="horizontal"
          style={GLASS_REGULAR_STYLE}
          indicatorClass="inset-y-[4px] rounded-full bg-black/[0.08] dark:bg-white/[0.16]"
          class="flex-row rounded-full p-[4px]"
        >
          <Each of={MOBILE_PRIMARY_TABS} key={(t) => t.id}>
            {(tab) => {
              const active = () =>
                tab().id === "more" ? isMoreTab() : activeTab() === tab().id;
              return (
                <Tab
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
                  class="flex-1 items-center justify-center py-1.5 rounded-full"
                >
                  <Text
                    class={`text-xs ${
                      active()
                        ? "text-[#007aff] dark:text-[#0a84ff]"
                        : "text-black/55 dark:text-white/55"
                    }`}
                  >
                    {tab().symbol}
                  </Text>
                  <Text
                    class={`text-[10px] font-semibold ${
                      active()
                        ? "text-[#007aff] dark:text-[#0a84ff]"
                        : "text-black/55 dark:text-white/55"
                    }`}
                  >
                    {tab().label}
                  </Text>
                </Tab>
              );
            }}
          </Each>
        </Tabs>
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
    backdrop="sidebar"
    defaultSize={{ width: 1120, height: 740 }}
    minSize={{ width: 840, height: 580 }}
  >
    <StrangerApp />
  </Window>
));