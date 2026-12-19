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
  isCoreBusy,
  proxiesMap,
  registerTrafficNavigator,
  selectProxyNode,
  switchOutboundMode,
  telemetry,
  toggleCoreRunning,
  trafficAlertCount,
  trafficSubTab,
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
import { DashboardPage } from "./pages/DashboardPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { ProxiesPage } from "./pages/ProxiesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TrafficPage } from "./pages/TrafficPage";

type DesktopTabId = "dashboard" | "proxies" | "traffic" | "profiles" | "settings";

interface NavItem {
  id: DesktopTabId;
  labelKey: TranslationKey;
  icon: IconName;
  alertCount?: () => number;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", labelKey: "nav.desktopHome", icon: "gauge" },
  { id: "proxies", labelKey: "nav.desktopProxies", icon: "network" },
  {
    id: "traffic",
    labelKey: "nav.desktopTraffic",
    icon: "barChart",
    alertCount: () => trafficAlertCount(),
  },
  { id: "profiles", labelKey: "nav.desktopProfiles", icon: "layers" },
  { id: "settings", labelKey: "nav.desktopSettings", icon: "settings" },
];

function resolveDesktopTab(tab: TabId): DesktopTabId {
  if (tab === "connections") return "traffic";
  if (
    tab === "dashboard" ||
    tab === "proxies" ||
    tab === "traffic" ||
    tab === "profiles" ||
    tab === "settings"
  ) {
    return tab;
  }
  return "dashboard";
}

const PAGE_TITLE_KEYS: Record<DesktopTabId, TranslationKey> = {
  dashboard: "nav.desktopHome",
  proxies: "nav.desktopProxies",
  traffic: "nav.desktopTraffic",
  profiles: "nav.desktopProfiles",
  settings: "nav.desktopSettings",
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
  const selected = () => resolveDesktopTab(activeTab()) === props.item.id;
  const alerts = () => props.item.alertCount?.() ?? 0;

  return (
    <Button
      testID={`sidebar-nav-${props.item.id}`}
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
      <If when={alerts() > 0}>
        <View
          class={`px-1.5 py-0.5 rounded-full ${
            selected() ? "bg-sidebar-primary-foreground/20" : "bg-warning/20"
          }`}
        >
          <Text
            class={`text-[10px] font-semibold tabular-nums ${
              selected() ? "text-sidebar-primary-foreground" : "text-warning"
            }`}
          >
            {String(alerts())}
          </Text>
        </View>
      </If>
    </Button>
  );
}

function DesktopPages() {
  const current = () => resolveDesktopTab(activeTab());
  return (
    <View class="flex-1 min-h-0">
      <If when={current() === "dashboard"}>
        <ScreenHost><DashboardPage /></ScreenHost>
      </If>
      <If when={current() === "proxies"}>
        <ScreenHost><ProxiesPage /></ScreenHost>
      </If>
      <If when={current() === "traffic"}>
        <ScreenHost><TrafficPage /></ScreenHost>
      </If>
      <If when={current() === "profiles"}>
        <ScreenHost><ProfilesPage /></ScreenHost>
      </If>
      <If when={current() === "settings"}>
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
    trafficSubTab.set("ranking");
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
            class="w-[216px] border-r border-sidebar-border"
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

            <View class="flex-1 px-3 pt-2 gap-1">
              <Each of={NAV_ITEMS} key={(item) => item.id}>
                {(item) => <SidebarNavRow item={item()} />}
              </Each>
            </View>

            <View class="h-[54px] px-4 justify-center border-t border-sidebar-border gap-1">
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
                sidebarOpen() ? "pl-6 pr-[300px]" : "pl-2 pr-[300px]"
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
                {t(PAGE_TITLE_KEYS[resolveDesktopTab(activeTab())] as any)}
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
      defaultSize={{ width: 1080, height: 720 }}
      minSize={{ width: 840, height: 560 }}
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