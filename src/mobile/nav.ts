import { computed, signal } from "nsh";
import { createNavStack, type NavStackState } from "nsh/base";
import type { TranslationKey } from "nsh/i18n";
import type { YamlEditorTarget } from "../features/profiles";
import { activeTab, rules, telemetry, trafficAlertCount } from "../store/appStore";
import type { TabId } from "../types";
import type { IconName } from "../ui";

export type PrimaryTabId = "dashboard" | "proxies" | "connections" | "profiles" | "more";
export type MoreSubRouteName = "traffic" | "rules" | "logs" | "toolbox" | "settings";

export type DashboardRoute = { name: "dashboard" };
export type ProxiesRoute = { name: "proxies" };
export type ConnectionsRoute = { name: "connections" };
export type ProfilesRoute =
  | { name: "profiles" }
  | { name: "yaml-editor"; target: YamlEditorTarget };
export type MoreRoute = { name: "more-hub" } | { name: MoreSubRouteName };

export const MOBILE_PRIMARY_TABS: Array<{
  id: PrimaryTabId;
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

export interface MoreMenuItem {
  id: MoreSubRouteName;
  labelKey: TranslationKey;
  subtitleKey: TranslationKey;
  icon: IconName;
  count?: () => number | null;
}

export const MORE_MONITOR_ITEMS: MoreMenuItem[] = [
  {
    id: "traffic",
    labelKey: "nav.traffic",
    subtitleKey: "nav.moreSubtitleTraffic",
    icon: "barChart",
    count: () => trafficAlertCount() || null,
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

export const MORE_SYSTEM_ITEMS: MoreMenuItem[] = [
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

export const dashboardStack = createNavStack<DashboardRoute>([{ name: "dashboard" }]);
export const proxiesStack = createNavStack<ProxiesRoute>([{ name: "proxies" }]);
export const connectionsStack = createNavStack<ConnectionsRoute>([{ name: "connections" }]);
export const profilesStack = createNavStack<ProfilesRoute>([{ name: "profiles" }]);
export const moreStack = createNavStack<MoreRoute>([{ name: "more-hub" }]);

export const primaryTabIndex = signal(0);

export const isPushedYamlEditor = computed(() => {
  if (primaryTabIndex() !== 3) return false;
  const routes = profilesStack.routes();
  return routes[routes.length - 1]?.name === "yaml-editor";
});

export function activeMobileStack(): NavStackState<any> {
  switch (primaryTabIndex()) {
    case 0:
      return dashboardStack;
    case 1:
      return proxiesStack;
    case 2:
      return connectionsStack;
    case 3:
      return profilesStack;
    default:
      return moreStack;
  }
}

export function syncActiveTabFromMobile() {
  const idx = primaryTabIndex();
  const tab = MOBILE_PRIMARY_TABS[idx]?.id ?? "dashboard";
  if (tab === "more") {
    const routes = moreStack.routes();
    const top = routes[routes.length - 1];
    activeTab.set(top && top.name !== "more-hub" ? top.name : "dashboard");
    return;
  }
  activeTab.set(tab);
}

export function selectPrimaryTab(index: number) {
  const target = MOBILE_PRIMARY_TABS[index];
  if (!target) return;
  if (primaryTabIndex() === index) {
    activeMobileStack().popToRoot();
  } else {
    primaryTabIndex.set(index);
  }
  syncActiveTabFromMobile();
}

export function openMoreRoute(name: MoreSubRouteName) {
  primaryTabIndex.set(4);
  const routes = moreStack.routes();
  const top = routes[routes.length - 1];
  if (top?.name === name) {
    syncActiveTabFromMobile();
    return;
  }
  if (routes.length === 1 && routes[0]?.name === "more-hub") {
    moreStack.push({ name });
  } else {
    moreStack.setRoutes([{ name: "more-hub" }, { name }]);
  }
  syncActiveTabFromMobile();
}

export function navigateMobile(target: TabId) {
  if (target === "dashboard") {
    primaryTabIndex.set(0);
    dashboardStack.popToRoot();
  } else if (target === "proxies") {
    primaryTabIndex.set(1);
    proxiesStack.popToRoot();
  } else if (target === "connections") {
    primaryTabIndex.set(2);
    connectionsStack.popToRoot();
  } else if (target === "profiles") {
    primaryTabIndex.set(3);
    profilesStack.popToRoot();
  } else {
    openMoreRoute(target);
    return;
  }
  syncActiveTabFromMobile();
}
