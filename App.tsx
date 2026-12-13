import {
  cleanup,
  computed,
  effect,
  locale,
  mount,
  platform,
  safeAreaInsets,
  Scroll,
  signal,
  Text,
  View,
} from "nsh";
import { Button, Tab, Tabs, TitleBar } from "nsh/base";
import { isAvailable as desktopAvailable, Tray, Window } from "nsh/desktop";
import { t } from "nsh/i18n";
import type { TranslationKey } from "nsh/i18n";
import { Icon as TabBarIcon, isAvailable as mobileAvailable, TabBar } from "nsh/mobile";
import { formatSpeed } from "./src/api/native";
import { ConnectionsScreen } from "./src/screens/ConnectionsScreen";
import { DashboardScreen } from "./src/screens/DashboardScreen";
import { LogsScreen } from "./src/screens/LogsScreen";
import { ProfilesScreen } from "./src/screens/ProfilesScreen";
import { ProxiesScreen } from "./src/screens/ProxiesScreen";
import { RulesScreen } from "./src/screens/RulesScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { ToolboxScreen } from "./src/screens/ToolboxScreen";
import { TrafficScreen } from "./src/screens/TrafficScreen";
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
  traySummaryText,
} from "./src/store/appStore";
import type { OutboundMode, TabId } from "./src/types";
import {
  animateLayout,
  Card,
  createEntranceMotion,
  Divider,
  GLASS_REGULAR,
  Icon,
  IconButton,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  QuickRuleModal,
  SegmentedControl,
  TableContextMenu,
  ToastBanner,
  ToolbarStatusButton,
  triggerSelectionHaptic,
} from "./src/ui";
import type { IconName } from "./src/ui";

interface NavItem {
  id: TabId;
  labelKey: TranslationKey;
  icon: IconName;
  section: "top" | "library" | "tools";
  count?: () => number | null;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", labelKey: "nav.dashboard", icon: "gauge", section: "top" },
  { id: "proxies", labelKey: "nav.proxies", icon: "network", section: "top" },
  {
    id: "profiles",
    labelKey: "nav.profiles",
    icon: "layers",
    section: "library",
    count: () => profiles().length || null,
  },
  {
    id: "connections",
    labelKey: "nav.connections",
    icon: "activity",
    section: "library",
    count: () => telemetry().activeConnections || null,
  },
  {
    id: "traffic",
    labelKey: "nav.traffic",
    icon: "barChart",
    section: "library",
  },
  {
    id: "logs",
    labelKey: "nav.logs",
    icon: "terminal",
    section: "library",
    count: () => telemetry().logs.length || null,
  },
  {
    id: "rules",
    labelKey: "nav.rules",
    icon: "filter",
    section: "library",
    count: () => rules().length || null,
  },
  { id: "toolbox", labelKey: "nav.toolbox", icon: "wrench", section: "tools" },
  { id: "settings", labelKey: "nav.settings", icon: "settings", section: "tools" },
];

const MOBILE_PRIMARY_TABS: Array<{
  id: TabId | "more";
  labelKey: TranslationKey;
  icon: IconName;
  symbol: string;
  selectedSymbol: string;
}> = [
  {
    id: "dashboard",
    labelKey: "nav.mobileHome",
    icon: "gauge",
    symbol: "house",
    selectedSymbol: "house.fill",
  },
  {
    id: "proxies",
    labelKey: "nav.mobileProxies",
    icon: "network",
    symbol: "globe",
    selectedSymbol: "globe",
  },
  {
    id: "connections",
    labelKey: "nav.mobileConnections",
    icon: "activity",
    symbol: "waveform.path.ecg",
    selectedSymbol: "waveform.path.ecg",
  },
  {
    id: "profiles",
    labelKey: "nav.mobileProfiles",
    icon: "layers",
    symbol: "square.stack.3d.up",
    selectedSymbol: "square.stack.3d.up.fill",
  },
  {
    id: "more",
    labelKey: "nav.mobileMore",
    icon: "ellipsis",
    symbol: "ellipsis.circle",
    selectedSymbol: "ellipsis.circle.fill",
  },
];

interface MoreMenuItem {
  id: TabId;
  labelKey: TranslationKey;
  subtitleKey: TranslationKey;
  icon: IconName;
  count?: () => number | null;
}

const MORE_MONITOR_ITEMS: MoreMenuItem[] = [
  {
    id: "traffic",
    labelKey: "nav.traffic",
    subtitleKey: "nav.moreSubtitleTraffic",
    icon: "barChart",
  },
  {
    id: "rules",
    labelKey: "nav.rules",
    subtitleKey: "nav.moreSubtitleRules",
    icon: "filter",
    count: () => rules().length || null,
  },
  {
    id: "logs",
    labelKey: "nav.logs",
    subtitleKey: "nav.moreSubtitleLogs",
    icon: "terminal",
    count: () => telemetry().logs.length || null,
  },
];

const MORE_SYSTEM_ITEMS: MoreMenuItem[] = [
  {
    id: "toolbox",
    labelKey: "nav.toolbox",
    subtitleKey: "nav.moreSubtitleTools",
    icon: "wrench",
  },
  {
    id: "settings",
    labelKey: "nav.settings",
    subtitleKey: "nav.moreSubtitleSettings",
    icon: "settings",
  },
];

const PAGE_TITLE_KEYS: Record<TabId, TranslationKey> = {
  dashboard: "nav.dashboard",
  proxies: "nav.proxies",
  profiles: "nav.profiles",
  connections: "nav.connections",
  traffic: "nav.traffic",
  logs: "nav.logs",
  rules: "nav.rules",
  toolbox: "nav.toolbox",
  settings: "nav.settings",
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
      <If when={activeTab() === "traffic"}>
        <ScreenHost><TrafficScreen /></ScreenHost>
      </If>
      <If when={activeTab() === "logs"}>
        <ScreenHost><LogsScreen /></ScreenHost>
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
          {t(props.item.labelKey as any)}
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

function handleToolbarRefresh() {
  void refreshStatusAndSettings();
  if (coreStatus().running) {
    const tab = activeTab();
    if (tab === "proxies") void refreshProxies();
    else if (tab === "connections") void refreshConnections(true);
    else if (tab === "rules") void refreshRules();
    else void refreshTelemetry();
  }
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

  return (
    <View class="flex-1">
      <View class="flex-1 flex-row">
        {/* Native macOS Edge-to-Edge Translucent Sidebar */}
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
            <TitleBar class="h-[52px]">
              <View class="flex-1 flex-row items-center justify-end gap-1.5 px-3">
                <IconButton
                  icon="sidebar"
                  accessibilityLabel={t("nav.collapseSidebar")}
                  onPress={toggleSidebar}
                />
              </View>
            </TitleBar>

            <View class="flex-1 px-3 pt-2 gap-0.5">
              <Each of={topItems} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>

              <Text class="px-2.5 pt-4 pb-1 text-[11px] font-semibold text-muted-foreground">
                {t("nav.sectionLibrary")}
              </Text>
              <Each of={libraryItems} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>

              <Text class="px-2.5 pt-4 pb-1 text-[11px] font-semibold text-muted-foreground">
                {t("nav.sectionTools")}
              </Text>
              <Each of={toolItems} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>
            </View>

            <View class="h-[58px] px-4 justify-center border-t border-sidebar-border gap-1.5">
              <View class="flex-row items-center justify-between">
                <View class="flex-row items-center gap-1.5">
                  <View
                    class={`size-1.5 rounded-full ${
                      coreStatus().running ? "bg-success" : "bg-muted-foreground/45"
                    }`}
                  />
                  <Text class="text-xs font-medium text-muted-foreground">
                    {coreStatus().running ? t("status.running") : t("status.stopped")}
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
                  accessibilityLabel={t("nav.expandSidebar")}
                  onPress={toggleSidebar}
                />
              </If>
              <Text role="header" class="text-[15px] font-semibold text-foreground">
                {t(PAGE_TITLE_KEYS[activeTab()] as any)}
              </Text>
            </View>
          </TitleBar>

          <ScreenContent />
        </View>
      </View>

      {/* Window-anchored Trailing Liquid Glass Toolbar */}
      <View
        desktop={{ windowDrag: false }}
        class="absolute top-0 right-6 h-[52px] flex-row items-center gap-2"
      >
        <IconButton
          icon="refresh"
          accessibilityLabel={t("nav.refreshStatus")}
          onPress={handleToolbarRefresh}
        />

        <SegmentedControl<OutboundMode>
          variant="glass"
          compact
          options={[
            { value: "rule", label: t("mode.rule") },
            { value: "global", label: t("mode.global") },
            { value: "direct", label: t("mode.direct") },
          ]}
          value={() => coreStatus().mode}
          onChange={(m) => void switchOutboundMode(m)}
        />

        <ToolbarStatusButton
          running={coreStatus().running}
          busy={busyAction() === "start" || busyAction() === "stop"}
          onPress={() => void toggleCoreRunning()}
        />
      </View>
    </View>
  );
}

function MoreMenuGroup(props: {
  title: string;
  items: MoreMenuItem[];
  onSelect: (id: TabId) => void;
}) {
  return (
    <View class="gap-1.5">
      <Text class="px-1 text-xs font-semibold text-muted-foreground">{props.title}</Text>
      <Card class="p-0 overflow-hidden">
        <Each of={props.items} key={(item) => item.id}>
          {(item, idx) => {
            const countVal = () => item().count?.() ?? null;
            return (
              <View>
                <If when={idx() > 0}>
                  <Divider />
                </If>
                <Button
                  onPress={() => {
                    triggerSelectionHaptic();
                    props.onSelect(item().id);
                  }}
                  class="min-h-[56px] px-4 py-3 flex-row items-center gap-3 active:bg-accent"
                >
                  <View class="size-8 rounded-(--radius) bg-primary/12 items-center justify-center">
                    <Icon name={item().icon} size={16} tone="primary" />
                  </View>
                  <View class="flex-1 min-w-0 gap-0.5">
                    <Text class="text-[15px] font-medium text-foreground">
                      {t(item().labelKey as any)}
                    </Text>
                    <Text class="line-clamp-1 text-xs text-muted-foreground">
                      {t(item().subtitleKey as any)}
                    </Text>
                  </View>
                  <If when={countVal() !== null}>
                    <Text class="text-xs font-medium text-muted-foreground tabular-nums">
                      {String(countVal())}
                    </Text>
                  </If>
                  <Icon name="chevronRight" size={15} tone="muted" />
                </Button>
              </View>
            );
          }}
        </Each>
      </Card>
    </View>
  );
}

function MoreHubScreen(props: { onSelect: (id: TabId) => void }) {
  const insets = safeAreaInsets();
  return (
    <Scroll
      class="flex-1"
      keyboardDismissMode="on-drag"
      contentClass="px-4 pt-2 gap-5"
      contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
      scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
    >
      <MoreMenuGroup
        title={t("nav.moreSectionMonitor")}
        items={MORE_MONITOR_ITEMS}
        onSelect={props.onSelect}
      />
      <MoreMenuGroup
        title={t("nav.moreSectionSystem")}
        items={MORE_SYSTEM_ITEMS}
        onSelect={props.onSelect}
      />
    </Scroll>
  );
}

function MobileShell() {
  const insets = safeAreaInsets();
  const moreHubOpen = signal(false);

  const isMoreTab = computed(
    () =>
      activeTab() === "traffic" ||
      activeTab() === "logs" ||
      activeTab() === "rules" ||
      activeTab() === "toolbox" ||
      activeTab() === "settings",
  );

  const activePrimaryIndex = computed(() => {
    if (moreHubOpen() || isMoreTab()) return 4;
    const idx = MOBILE_PRIMARY_TABS.findIndex((item) => item.id === activeTab());
    return idx >= 0 ? idx : 0;
  });

  const handlePrimaryTabSelect = (index: number) => {
    const target = MOBILE_PRIMARY_TABS[index];
    if (!target) return;
    triggerSelectionHaptic();
    if (target.id === "more") {
      moreHubOpen.set(true);
    } else {
      moreHubOpen.set(false);
      activeTab.set(target.id);
    }
  };

  return (
    <View
      class="flex-1 bg-background"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <View class="min-h-[52px] px-4 flex-row items-center justify-between gap-2">
        <If
          when={isMoreTab() && !moreHubOpen()}
          else={
            <Text role="header" class="flex-1 min-w-0 line-clamp-1 text-2xl font-bold text-foreground">
              {moreHubOpen() ? t("nav.mobileMore") : t(PAGE_TITLE_KEYS[activeTab()] as any)}
            </Text>
          }
        >
          <View class="flex-1 min-w-0 flex-row items-center gap-2">
            <Button
              accessibilityLabel={t("nav.backToMore")}
              onPress={() => {
                triggerSelectionHaptic();
                moreHubOpen.set(true);
              }}
              class="min-h-[40px] -ml-1.5 pr-2 flex-row items-center gap-0.5 active:opacity-60"
            >
              <Icon name="chevronLeft" size={18} tone="primary" />
              <Text class="text-[15px] font-medium text-primary">{t("nav.backToMore")}</Text>
            </Button>
            <Text role="header" class="flex-1 min-w-0 line-clamp-1 text-lg font-bold text-foreground">
              {t(PAGE_TITLE_KEYS[activeTab()] as any)}
            </Text>
          </View>
        </If>

        <View class="flex-row items-center gap-2">
          <IconButton
            icon="refresh"
            accessibilityLabel={t("nav.refreshStatus")}
            onPress={handleToolbarRefresh}
          />
          <ToolbarStatusButton
            running={coreStatus().running}
            busy={busyAction() === "start" || busyAction() === "stop"}
            onPress={() => void toggleCoreRunning()}
          />
        </View>
      </View>

      <View class="flex-1 min-h-0">
        <If when={moreHubOpen()} else={<ScreenContent />}>
          <ScreenHost>
            <MoreHubScreen
              onSelect={(id) => {
                moreHubOpen.set(false);
                activeTab.set(id);
              }}
            />
          </ScreenHost>
        </If>
      </View>

      <If
        when={mobileAvailable}
        else={
          <View
            class="absolute bottom-0 left-0 right-0 px-4 pt-1"
            style={{ paddingBottom: Math.max(8, insets().bottom) }}
          >
            <Tabs
              orientation="horizontal"
              style={GLASS_REGULAR}
              indicatorClass="inset-y-[4px] rounded-full bg-foreground/10"
              class="flex-row rounded-full p-[4px]"
            >
              <Each of={MOBILE_PRIMARY_TABS} key={(tItem) => tItem.id}>
                {(tab, idx) => {
                  const active = () => activePrimaryIndex() === idx();
                  return (
                    <Tab
                      selected={active()}
                      onPress={() => handlePrimaryTabSelect(idx())}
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
                        {t(tab().labelKey as any)}
                      </Text>
                    </Tab>
                  );
                }}
              </Each>
            </Tabs>
          </View>
        }
      >
        <TabBar
          class="absolute bottom-0 left-0 right-0"
          selectedIndex={activePrimaryIndex()}
          onChange={({ index }) => handlePrimaryTabSelect(index)}
          items={MOBILE_PRIMARY_TABS.map((tab) => ({
            title: t(tab.labelKey as any),
            icon: <TabBarIcon symbol={tab.symbol} />,
            selectedIcon: <TabBarIcon symbol={tab.selectedSymbol} />,
          }))}
        />
      </If>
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
    if (tab === "proxies") void refreshProxies();
    if (tab === "rules") void refreshRules();
    if (tab === "connections" && coreStatus().running) void refreshConnections();
  });

  const trayKey = computed(() => {
    const st = coreStatus();
    return `${locale()}|${st.running}|${st.mode}`;
  });

  effect(() => {
    if (!desktopAvailable || platform.os !== "macos") return;
    trayKey();
    const st = coreStatus();
    Tray.set({
      tooltip: t("tray.tooltip"),
      title: [{ text: `Stranger · ${traySummaryText()}` }],
      menu: [
        {
          label: st.running ? t("tray.stopCore") : t("tray.startCore"),
          onSelect: () => void toggleCoreRunning(),
        },
        { type: "separator" },
        {
          label: t("tray.modeRule"),
          checked: st.mode === "rule",
          onSelect: () => void switchOutboundMode("rule"),
        },
        {
          label: t("tray.modeGlobal"),
          checked: st.mode === "global",
          onSelect: () => void switchOutboundMode("global"),
        },
        {
          label: t("tray.modeDirect"),
          checked: st.mode === "direct",
          onSelect: () => void switchOutboundMode("direct"),
        },
        { type: "separator" },
        { label: t("tray.quit"), role: "quit" },
      ],
    });
  });

  return (
    <View class="flex-1">
      <If when={platform.desktop} else={<MobileShell />}>
        <DesktopShell />
      </If>
      <TableContextMenu />
      <QuickRuleModal />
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