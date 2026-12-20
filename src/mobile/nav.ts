import { computed, signal } from "nsh";
import { createNavStack, type NavStackState } from "nsh/base";
import type { TranslationKey } from "nsh/i18n";
import type { YamlEditorTarget } from "../features/profiles";
import { activeTab, trafficSubTab } from "../store/appStore";
import type { TabId } from "../types";
import type { IconName } from "../ui";

export type PrimaryTabId = "dashboard" | "proxies" | "traffic" | "profiles" | "settings";

export type DashboardRoute = { name: "dashboard" };
export type ProxiesRoute = { name: "proxies" };
export type TrafficRoute = { name: "traffic" };
export type ProfilesRoute =
  | { name: "profiles" }
  | { name: "yaml-editor"; target: YamlEditorTarget };
export type SettingsRoute = { name: "settings" };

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
    labelKey: "nav.desktopProxies",
    icon: "network",
    symbol: "globe",
    selectedSymbol: "globe",
  },
  {
    id: "traffic",
    labelKey: "nav.desktopTraffic",
    icon: "barChart",
    symbol: "chart.bar",
    selectedSymbol: "chart.bar.fill",
  },
  {
    id: "profiles",
    labelKey: "nav.mobileProfiles",
    icon: "layers",
    symbol: "square.stack.3d.up",
    selectedSymbol: "square.stack.3d.up.fill",
  },
  {
    id: "settings",
    labelKey: "nav.mobileSettings",
    icon: "settings",
    symbol: "gearshape",
    selectedSymbol: "gearshape.fill",
  },
];

export const dashboardStack = createNavStack<DashboardRoute>([{ name: "dashboard" }]);
export const proxiesStack = createNavStack<ProxiesRoute>([{ name: "proxies" }]);
export const trafficStack = createNavStack<TrafficRoute>([{ name: "traffic" }]);
export const profilesStack = createNavStack<ProfilesRoute>([{ name: "profiles" }]);
export const settingsStack = createNavStack<SettingsRoute>([{ name: "settings" }]);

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
      return trafficStack;
    case 3:
      return profilesStack;
    default:
      return settingsStack;
  }
}

export function syncActiveTabFromMobile() {
  const idx = primaryTabIndex();
  const tab = MOBILE_PRIMARY_TABS[idx]?.id ?? "dashboard";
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

export function navigateMobile(target: TabId) {
  if (target === "dashboard") {
    primaryTabIndex.set(0);
    dashboardStack.popToRoot();
  } else if (target === "proxies") {
    primaryTabIndex.set(1);
    proxiesStack.popToRoot();
  } else if (target === "traffic") {
    primaryTabIndex.set(2);
    trafficSubTab.set("ranking");
    trafficStack.popToRoot();
  } else if (target === "connections") {
    primaryTabIndex.set(2);
    trafficSubTab.set("connections");
    trafficStack.popToRoot();
  } else if (target === "profiles") {
    primaryTabIndex.set(3);
    profilesStack.popToRoot();
  } else if (target === "settings") {
    primaryTabIndex.set(4);
    settingsStack.popToRoot();
  } else {
    primaryTabIndex.set(0);
    dashboardStack.popToRoot();
  }
  syncActiveTabFromMobile();
}
