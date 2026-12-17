import { cleanup, computed, effect, locale, platform, signal, Text, View } from "nsh";
import { Button, TitleBar } from "nsh/base";
import {
  Application,
  isAvailable as desktopAvailable,
  type MenuItem,
  Tray,
  Window,
  type WindowRef,
} from "nsh/desktop";
import { t } from "nsh/i18n";
import type { TranslationKey } from "nsh/i18n";
import { extractProxyGroups, formatSpeed } from "../api/native";
import {
  activeTab,
  appSettings,
  copyTerminalProxyCommand,
  coreStatus,
  coreTransition,
  flushFakeIpCacheAction,
  handleToolbarRefresh,
  isCoreBusy,
  profiles,
  proxiesMap,
  registerTrafficNavigator,
  rules,
  selectProxyNode,
  switchOutboundMode,
  telemetry,
  toggleCoreRunning,
  trafficAlertCount,
  traySummaryText,
  useAppLifecycle,
} from "../store/appStore";
import type { OutboundMode, TabId } from "../types";
import {
  animateLayout,
  createEntranceMotion,
  Icon,
  IconButton,
  type IconName,
  SegmentedControl,
  TableContextMenu,
  ToastBanner,
  ToolbarStatusButton,
} from "../ui";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LogsPage } from "./pages/LogsPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { ProxiesPage } from "./pages/ProxiesPage";
import { RulesPage } from "./pages/RulesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ToolboxPage } from "./pages/ToolboxPage";
import { TrafficPage } from "./pages/TrafficPage";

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
    count: () => trafficAlertCount() || null,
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

function DesktopPages() {
  return (
    <View class="flex-1 min-h-0">
      <If when={activeTab() === "dashboard"}>
        <ScreenHost><DashboardPage /></ScreenHost>
      </If>
      <If when={activeTab() === "proxies"}>
        <ScreenHost><ProxiesPage /></ScreenHost>
      </If>
      <If when={activeTab() === "profiles"}>
        <ScreenHost><ProfilesPage /></ScreenHost>
      </If>
      <If when={activeTab() === "connections"}>
        <ScreenHost><ConnectionsPage /></ScreenHost>
      </If>
      <If when={activeTab() === "traffic"}>
        <ScreenHost><TrafficPage /></ScreenHost>
      </If>
      <If when={activeTab() === "logs"}>
        <ScreenHost><LogsPage /></ScreenHost>
      </If>
      <If when={activeTab() === "rules"}>
        <ScreenHost><RulesPage /></ScreenHost>
      </If>
      <If when={activeTab() === "toolbox"}>
        <ScreenHost><ToolboxPage /></ScreenHost>
      </If>
      <If when={activeTab() === "settings"}>
        <ScreenHost><SettingsPage /></ScreenHost>
      </If>
    </View>
  );
}

let mainWindowRef: WindowRef | null = null;

function showMainWindow() {
  if (!mainWindowRef) return;
  mainWindowRef.show();
  mainWindowRef.focus();
}

function DesktopShellContent() {
  registerTrafficNavigator(() => {
    showMainWindow();
    activeTab.set("traffic");
  });
  useAppLifecycle();

  effect(() => {
    if (!desktopAvailable || platform.os !== "macos") return;
    Application.setQuitMode("explicit");
    const stopReopen = Application.on("reopen", () => {
      showMainWindow();
    });
    cleanup(() => stopReopen());
  });

  let appliedStartMinimized = false;
  effect(() => {
    if (!desktopAvailable || platform.os !== "macos") return;
    if (appliedStartMinimized) return;
    const s = appSettings();
    if (s.startMinimized && mainWindowRef) {
      appliedStartMinimized = true;
      mainWindowRef.hide();
    }
  });

  const trayKey = computed(() => {
    const st = coreStatus();
    const transition = coreTransition();
    const groups = extractProxyGroups(proxiesMap(), st.mode)
      .filter((g) => g.selectable)
      .slice(0, 8)
      .map((g) => `${g.name}:${g.now}:${g.all.length}`)
      .join(",");
    return `${locale()}|${st.running}|${transition ?? ""}|${st.mode}|${groups}`;
  });

  effect(() => {
    if (!desktopAvailable || platform.os !== "macos") return;
    trayKey();
    const st = coreStatus();
    const transition = coreTransition();
    const selectableGroups = extractProxyGroups(proxiesMap(), st.mode)
      .filter((g) => g.selectable && g.all.length > 0)
      .slice(0, 8);

    const groupSubmenu: MenuItem[] = selectableGroups.map((g) => ({
      label: `${g.name} (${g.now || "-"})`,
      submenu: g.all.slice(0, 40).map((node) => ({
        label: node,
        checked: g.now === node,
        onSelect: () => void selectProxyNode(g.name, node),
      })),
    }));

    Tray.set({
      tooltip: t("tray.tooltip"),
      title: [{ text: `Stranger · ${traySummaryText()}` }],
      menu: [
        {
          label: t("tray.showWindow"),
          onSelect: () => showMainWindow(),
        },
        {
          label:
            transition === "starting"
              ? t("status.starting")
              : transition === "stopping"
                ? t("status.stopping")
                : st.running
                  ? t("tray.stopCore")
                  : t("tray.startCore"),
          disabled: transition !== null,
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
        ...(groupSubmenu.length > 0
          ? [
              { type: "separator" as const },
              {
                label: t("tray.proxyGroups"),
                submenu: groupSubmenu,
              },
            ]
          : []),
        { type: "separator" },
        {
          label: t("tray.copyTerminalProxy"),
          onSelect: () => void copyTerminalProxyCommand(),
        },
        {
          label: t("tray.flushFakeIp"),
          disabled: !st.running,
          onSelect: () => void flushFakeIpCacheAction(),
        },
        { type: "separator" },
        { label: t("tray.quit"), role: "quit" },
      ],
    });
  });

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
                      coreTransition() !== null
                        ? "bg-warning"
                        : coreStatus().running
                          ? "bg-success"
                          : "bg-muted-foreground/45"
                    }`}
                  />
                  <Text class="text-xs font-medium text-muted-foreground">
                    {coreTransition() === "starting"
                      ? t("status.starting")
                      : coreTransition() === "stopping"
                        ? t("status.stopping")
                        : coreStatus().running
                          ? t("status.running")
                          : t("status.stopped")}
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

          <DesktopPages />
        </View>
      </View>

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
          testID="toolbar-core-toggle"
          running={coreStatus().running}
          busy={isCoreBusy()}
          transition={coreTransition()}
          onPress={() => void toggleCoreRunning()}
        />
      </View>

      <TableContextMenu />
      <ToastBanner />
    </View>
  );
}

export function DesktopApp() {
  return (
    <Window
      id="main"
      title="Stranger"
      titleBar={{ style: "hidden", height: 52 }}
      transparent
      backdrop="sidebar"
      closeOnPress={false}
      defaultSize={{ width: 1120, height: 740 }}
      minSize={{ width: 840, height: 580 }}
      ref={(node) => {
        mainWindowRef = node;
      }}
      onClosePress={() => {
        if (appSettings().closeToTray !== false) {
          mainWindowRef?.hide();
        } else {
          Application.quit();
        }
      }}
    >
      <DesktopShellContent />
    </Window>
  );
}
