import { cleanup, computed, effect, mount, platform, signal, Text, View } from "nsh";
import { Button, TitleBar } from "nsh/base";
import { Application, isAvailable as desktopAvailable, Tray, Window } from "nsh/desktop";
import { api, formatSpeed } from "./src/api/native";
import { StatusPill, ToastBanner } from "./src/components/ui";
import { ConnectionsScreen } from "./src/screens/ConnectionsScreen";
import { DashboardScreen } from "./src/screens/DashboardScreen";
import { ProfilesScreen } from "./src/screens/ProfilesScreen";
import { ProxiesScreen } from "./src/screens/ProxiesScreen";
import { RulesScreen } from "./src/screens/RulesScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { ToolboxScreen } from "./src/screens/ToolboxScreen";
import {
  activeTab,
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
import type { TabId } from "./src/types";

interface NavItem {
  id: TabId;
  label: string;
  shortLabel: string;
  badge?: () => string | null;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "仪表盘", shortLabel: "首页" },
  { id: "proxies", label: "策略组", shortLabel: "策略" },
  { id: "profiles", label: "配置与覆写", shortLabel: "配置" },
  {
    id: "connections",
    label: "连接与日志",
    shortLabel: "连接",
    badge: () => {
      const n = telemetry().activeConnections;
      return n > 0 ? String(n) : null;
    },
  },
  { id: "rules", label: "分流规则", shortLabel: "规则" },
  { id: "toolbox", label: "网络工具箱", shortLabel: "工具" },
  { id: "settings", label: "设置", shortLabel: "设置" },
];

const MOBILE_PRIMARY_TABS: Array<{ id: TabId | "more"; label: string }> = [
  { id: "dashboard", label: "首页" },
  { id: "proxies", label: "策略" },
  { id: "connections", label: "连接" },
  { id: "profiles", label: "配置" },
  { id: "more", label: "更多" },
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
    <View class="flex-1 bg-slate-50 dark:bg-slate-950">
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

function DesktopShell() {
  return (
    <View class="flex-1 flex-row bg-slate-50 dark:bg-slate-950">
      {/* Left Stash-style Sidebar */}
      <View class="w-56 border-r border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/95">
        <TitleBar class="h-11 px-3 flex-row items-center justify-end">
          <View
            class={`size-2 rounded-full ${
              coreStatus().running ? "bg-emerald-500" : "bg-slate-400"
            }`}
          />
        </TitleBar>

        {/* Brand header */}
        <View class="px-4 pt-1 pb-4 gap-1">
          <Text class="text-lg font-extrabold text-slate-950 dark:text-white">
            Stranger
          </Text>
          <Text class="text-[11px] text-slate-500 dark:text-slate-400">
            {coreStatus().running
              ? `mihomo ${coreStatus().coreVersion ?? "运行中"}`
              : "未启动 · mihomo"}
          </Text>
        </View>

        {/* Navigation list */}
        <View class="flex-1 px-2.5 gap-1">
          <Each of={NAV_ITEMS} key={(item) => item.id}>
            {(item) => {
              const selected = () => activeTab() === item().id;
              const badgeVal = () => item().badge?.() ?? null;
              return (
                <Button
                  selected={selected()}
                  onPress={() => activeTab.set(item().id)}
                  class={`flex-row items-center justify-between rounded-xl px-3 py-2.5 active:opacity-80 ${
                    selected()
                      ? "bg-stash-500/12 dark:bg-stash-500/20"
                      : "bg-transparent hover:bg-slate-200/60 dark:hover:bg-slate-800/70"
                  }`}
                >
                  <Text
                    class={`text-sm font-semibold ${
                      selected()
                        ? "text-stash-600 dark:text-stash-400"
                        : "text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {item().label}
                  </Text>
                  <If when={badgeVal()}>
                    <View class="rounded-full bg-stash-500/15 px-2 py-0.5">
                      <Text class="text-[10px] font-bold text-stash-600 dark:text-stash-400 tabular-nums">
                        {badgeVal()}
                      </Text>
                    </View>
                  </If>
                </Button>
              );
            }}
          </Each>
        </View>

        {/* Bottom live throughput widget */}
        <View class="p-3 m-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-950/70 gap-1.5">
          <View class="flex-row items-center justify-between">
            <Text class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              实时速率
            </Text>
            <View
              class={`size-1.5 rounded-full ${
                coreStatus().running ? "bg-emerald-500" : "bg-slate-400"
              }`}
            />
          </View>
          <Text class="text-xs font-bold text-stash-600 dark:text-stash-400 tabular-nums">
            ↓ {formatSpeed(telemetry().down)}
          </Text>
          <Text class="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            ↑ {formatSpeed(telemetry().up)}
          </Text>
        </View>
      </View>

      {/* Main Detail Pane */}
      <View class="flex-1">
        <TitleBar class="h-11 border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 px-5 flex-row items-center justify-between">
          <Text class="text-sm font-bold text-slate-900 dark:text-slate-50">
            {PAGE_TITLES[activeTab()]}
          </Text>
          <View class="flex-row items-center gap-2">
            <StatusPill
              label={
                coreStatus().mode === "global"
                  ? "全局"
                  : coreStatus().mode === "direct"
                    ? "直连"
                    : "规则"
              }
              tone="blue"
            />
            <StatusPill
              label={coreStatus().running ? "运行中" : "已停止"}
              tone={coreStatus().running ? "emerald" : "slate"}
            />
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
      class="flex-1 bg-slate-50 dark:bg-slate-950"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      {/* iOS Top Navigation Header */}
      <View class="h-12 px-4 border-b border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 flex-row items-center justify-between">
        <Text class="text-lg font-extrabold text-slate-950 dark:text-white">
          {PAGE_TITLES[activeTab()]}
        </Text>
        <View class="flex-row items-center gap-2">
          <StatusPill
            label={coreStatus().running ? "已连接" : "未连接"}
            tone={coreStatus().running ? "emerald" : "slate"}
          />
        </View>
      </View>

      {/* Secondary sub-bar when in More section (Rules / Toolbox / Settings) */}
      <If when={isMoreTab() || showMoreMenu()}>
        <View class="flex-row items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200/70 dark:border-slate-800">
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
                  class={`flex-1 items-center rounded-lg py-1.5 ${
                    sel()
                      ? "bg-stash-500 text-white"
                      : "bg-slate-100 dark:bg-slate-800"
                  }`}
                >
                  <Text
                    class={`text-xs font-semibold ${
                      sel() ? "text-white" : "text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {sub().label}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </If>

      {/* Screen Content */}
      <ScreenContent />

      {/* iOS Bottom Tab Bar */}
      <View class="flex-row border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-2 py-1.5">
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
                class="flex-1 items-center justify-center py-2 rounded-xl active:opacity-70"
              >
                <View
                  class={`h-1 w-5 rounded-full mb-1 ${
                    active() ? "bg-stash-500" : "bg-transparent"
                  }`}
                />
                <Text
                  class={`text-xs font-semibold ${
                    active()
                      ? "text-stash-600 dark:text-stash-400"
                      : "text-slate-500 dark:text-slate-400"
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
  );
}

function StrangerApp() {
  // Initial load & periodic telemetry / screen-aware polling
  effect(() => {
    void refreshStatusAndSettings().then(() => {
      if (coreStatus().running) {
        void Promise.all([refreshProxies(), refreshRules(), refreshConnections()]);
      }
    });

    const timer = setInterval(() => {
      void refreshTelemetry();
      const tab = activeTab();
      if (coreStatus().running) {
        if (tab === "connections") void refreshConnections();
        if (tab === "proxies" && Object.keys(coreStatus()).length > 0) {
          // keep proxies fresh without overriding user interaction
        }
      }
    }, 1500);

    cleanup(() => clearInterval(timer));
  });

  // Load tab data when switching tabs
  effect(() => {
    const tab = activeTab();
    if (!coreStatus().running) return;
    if (tab === "proxies") void refreshProxies();
    if (tab === "connections") void refreshConnections();
    if (tab === "rules") void refreshRules();
  });

  // macOS Menu Bar Tray & graceful quit cleanup
  const trayKey = computed(() => {
    const st = coreStatus();
    return `${st.running}|${st.mode}|${st.systemProxyEnabled}`;
  });

  effect(() => {
    if (!desktopAvailable || platform.os !== "macos") return;
    // Track only tray-relevant state so NSMenu is not rebuilt during 1.5s telemetry polls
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
      // Disable macOS system proxy cleanly on exit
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
    titleBar={{ style: "hidden", height: 44 }}
    defaultSize={{ width: 1120, height: 740 }}
    minSize={{ width: 820, height: 560 }}
  >
    <StrangerApp />
  </Window>
));