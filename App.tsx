import { cleanup, computed, effect, mount, platform, signal, Text, View } from "nsh";
import { Button, Tab, Tabs, TitleBar } from "nsh/base";
import { Application, isAvailable as desktopAvailable, Tray, Window } from "nsh/desktop";
import { api, formatSpeed } from "./src/api/native";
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
import {
  animateLayout,
  createEntranceMotion,
  GLASS_REGULAR,
  Icon,
  IconButton,
  SegmentedControl,
  ToastBanner,
  ToolbarStatusButton,
} from "./src/ui";
import type { IconName } from "./src/ui";

interface NavItem {
  id: TabId;
  label: string;
  icon: IconName;
  section: "top" | "library" | "tools";
  count?: () => number | null;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "仪表盘", icon: "gauge", section: "top" },
  { id: "proxies", label: "策略组", icon: "network", section: "top" },
  {
    id: "profiles",
    label: "配置与覆写",
    icon: "layers",
    section: "library",
    count: () => profiles().length || null,
  },
  {
    id: "connections",
    label: "连接与日志",
    icon: "activity",
    section: "library",
    count: () => telemetry().activeConnections || null,
  },
  {
    id: "rules",
    label: "分流规则",
    icon: "filter",
    section: "library",
    count: () => rules().length || null,
  },
  { id: "toolbox", label: "网络工具箱", icon: "wrench", section: "tools" },
  { id: "settings", label: "设置", icon: "settings", section: "tools" },
];

const MOBILE_PRIMARY_TABS: Array<{ id: TabId | "more"; label: string; icon: IconName }> = [
  { id: "dashboard", label: "首页", icon: "gauge" },
  { id: "proxies", label: "策略", icon: "network" },
  { id: "connections", label: "连接", icon: "activity" },
  { id: "profiles", label: "配置", icon: "layers" },
  { id: "more", label: "更多", icon: "ellipsis" },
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

function ScreenHost(props: { children: any }) {
  const enter = createEntranceMotion(5, 180);
  return (
    <View class="flex-1" style={enter.style}>
      {props.children}
    </View>
  );
}

function ScreenContent() {
  return (
    <View class="flex-1 min-h-0">
      <If when={activeTab() === "dashboard"}>
        <ScreenHost><DashboardScreen /></ScreenHost>
      </If>
      <If when={activeTab() === "proxies"}>
        <ScreenHost><ProxiesScreen /></ScreenHost>
      </If>
      <If when={activeTab() === "profiles"}>
        <ScreenHost><ProfilesScreen /></ScreenHost>
      </If>
      <If when={activeTab() === "connections"}>
        <ScreenHost><ConnectionsScreen /></ScreenHost>
      </If>
      <If when={activeTab() === "rules"}>
        <ScreenHost><RulesScreen /></ScreenHost>
      </If>
      <If when={activeTab() === "toolbox"}>
        <ScreenHost><ToolboxScreen /></ScreenHost>
      </If>
      <If when={activeTab() === "settings"}>
        <ScreenHost><SettingsScreen /></ScreenHost>
      </If>
    </View>
  );
}

function SidebarNavRow(props: { item: NavItem }) {
  const selected = () => activeTab() === props.item.id;
  const countVal = () => props.item.count?.() ?? null;
  return (
    <Button
      selected={selected()}
      onPress={() => activeTab.set(props.item.id)}
      class={`h-8 flex-row items-center justify-between rounded-(--radius) px-2.5 transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-sidebar-ring ${
        selected() ? "bg-sidebar-primary" : "bg-transparent hover:bg-sidebar-accent"
      }`}
    >
      <View class="flex-row items-center gap-2.5">
        <View class="w-4 items-center justify-center">
          <Icon
            name={props.item.icon}
            size={15}
            tone={selected() ? "primaryForeground" : "primary"}
          />
        </View>
        <Text
          class={`text-[13px] ${
            selected()
              ? "font-semibold text-sidebar-primary-foreground"
              : "font-normal text-sidebar-foreground"
          }`}
        >
          {props.item.label}
        </Text>
      </View>
      <If when={countVal() !== null}>
        <Text
          class={`text-xs tabular-nums ${
            selected()
              ? "font-medium text-sidebar-primary-foreground/90"
              : "text-muted-foreground"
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

  const toggleSidebar = () => {
    animateLayout("ease");
    sidebarOpen.update((v) => !v);
  };

  const handleToolbarRefresh = () => {
    void refreshStatusAndSettings();
    if (coreStatus().running) {
      const tab = activeTab();
      if (tab === "proxies") void refreshProxies();
      else if (tab === "connections") void refreshConnections();
      else if (tab === "rules") void refreshRules();
      else void refreshTelemetry();
    }
  };

  return (
    <View class="flex-1">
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
            class="w-[232px] border-r border-sidebar-border"
          >
            {/* Sidebar TitleBar: padding lives on inner View so TitleBar preserves macOS traffic-light inset */}
            <TitleBar class="h-[52px]">
              <View class="flex-1 flex-row items-center justify-end gap-1.5 px-3">
                <IconButton
                  icon="sidebar"
                  accessibilityLabel="收起侧边栏"
                  onPress={toggleSidebar}
                />
              </View>
            </TitleBar>

            {/* Navigation Sections */}
            <View class="flex-1 px-3 pt-2 gap-0.5">
              <Each of={topItems} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>

              <Text class="px-2.5 pt-4 pb-1 text-[11px] font-semibold text-muted-foreground">
                资源库
              </Text>
              <Each of={libraryItems} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>

              <Text class="px-2.5 pt-4 pb-1 text-[11px] font-semibold text-muted-foreground">
                工具与偏好
              </Text>
              <Each of={toolItems} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>
            </View>

            {/* Quiet Footer Telemetry Strip */}
            <View class="px-4 py-3 border-t border-sidebar-border gap-1.5">
              <View class="flex-row items-center justify-between">
                <View class="flex-row items-center gap-1.5">
                  <View
                    class={`size-1.5 rounded-full ${
                      coreStatus().running ? "bg-success" : "bg-muted-foreground/45"
                    }`}
                  />
                  <Text class="text-xs font-medium text-muted-foreground">
                    {coreStatus().running ? "PacketTunnel" : "未启动"}
                  </Text>
                </View>
                <Text class="text-[11px] text-muted-foreground tabular-nums">
                  {coreStatus().coreVersion ?? "mihomo"}
                </Text>
              </View>
              <View class="flex-row items-center justify-between">
                <View class="flex-row items-center gap-1">
                  <Icon name="arrowDown" size={11} tone="primary" />
                  <Text class="text-[11px] font-medium text-primary tabular-nums">
                    {formatSpeed(telemetry().down)}
                  </Text>
                </View>
                <View class="flex-row items-center gap-1">
                  <Icon name="arrowUp" size={11} tone="success" />
                  <Text class="text-[11px] font-medium text-success tabular-nums">
                    {formatSpeed(telemetry().up)}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </If>

        {/* Crisp Opaque macOS Content Canvas */}
        <View class="flex-1 min-w-0 bg-background">
          <TitleBar class="h-[52px]">
            <View
              class={`flex-1 flex-row items-center gap-2.5 ${
                sidebarOpen() ? "pl-6 pr-[340px]" : "pl-2 pr-[340px]"
              }`}
            >
              <If when={!sidebarOpen()}>
                <IconButton
                  icon="sidebar"
                  accessibilityLabel="展开侧边栏"
                  onPress={toggleSidebar}
                />
              </If>
              <Text role="header" class="text-[15px] font-semibold text-foreground">
                {PAGE_TITLES[activeTab()]}
              </Text>
            </View>
          </TitleBar>

          <ScreenContent />
        </View>
      </View>

      {/* Window-anchored Trailing Liquid Glass Toolbar: stays completely stationary when sidebar toggles */}
      <View
        desktop={{ windowDrag: false }}
        class="absolute top-0 right-6 h-[52px] flex-row items-center gap-2"
      >
        <IconButton
          icon="refresh"
          accessibilityLabel="刷新状态"
          onPress={handleToolbarRefresh}
        />

        <View class="w-[186px]">
          <SegmentedControl<OutboundMode>
            variant="glass"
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

        <ToolbarStatusButton
          running={coreStatus().running}
          busy={busyAction() === "start" || busyAction() === "stop"}
          onPress={() => void toggleCoreRunning()}
        />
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
      class="flex-1 bg-background"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      {/* iOS Top Navigation Header */}
      <View class="h-12 px-4 flex-row items-center justify-between">
        <Text role="header" class="text-xl font-bold text-foreground">
          {PAGE_TITLES[activeTab()]}
        </Text>
        <ToolbarStatusButton
          running={coreStatus().running}
          busy={busyAction() === "start" || busyAction() === "stop"}
          onPress={() => void toggleCoreRunning()}
        />
      </View>

      {/* Secondary Liquid Glass Segmented Switcher for More Section */}
      <If when={isMoreTab() || showMoreMenu()}>
        <View class="px-4 pb-2">
          <SegmentedControl<TabId>
            variant="glass"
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

      <ScreenContent />

      {/* iOS 27 Floating Liquid Glass Tab Bar */}
      <View class="px-4 pt-1 pb-2">
        <Tabs
          orientation="horizontal"
          style={GLASS_REGULAR}
          indicatorClass="inset-y-[4px] rounded-full bg-foreground/10"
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
                  class="flex-1 min-h-[44px] items-center justify-center gap-0.5 rounded-full"
                >
                  <Icon
                    name={tab().icon}
                    size={16}
                    tone={active() ? "primary" : "muted"}
                  />
                  <Text
                    class={`text-[10px] font-semibold ${
                      active() ? "text-primary" : "text-muted-foreground"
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