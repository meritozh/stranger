import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { api, getLatestDelay, latencyTone } from "../api/native";
import {
  coreStatus,
  delayOverrides,
  proxiesMap,
  proxyProviders,
  refreshProxies,
  showToast,
} from "../store/appStore";
import { extractProxyGroups } from "../api/native";
import { animateLayout } from "../ui";

export type ProxySortBy = "default" | "latency" | "name";
export type ProxyViewStyle = "grid" | "list";

export function delayBadgeColorClass(ms: number | null): string {
  switch (latencyTone(ms)) {
    case "fast":
      return "text-success";
    case "medium":
      return "text-warning";
    case "slow":
    case "timeout":
      return "text-destructive";
    default:
      return "text-muted-foreground";
  }
}

export function createProxiesController() {
  const search = signal("");
  const sortBy = signal<ProxySortBy>("default");
  const viewStyle = signal<ProxyViewStyle>("grid");
  const collapsed = signal<Record<string, boolean>>({});
  const updatingProvider = signal<string | null>(null);
  const refreshing = signal(false);

  const handleRefresh = async () => {
    refreshing.set(true);
    try {
      await refreshProxies();
    } finally {
      refreshing.set(false);
    }
  };

  const groups = computed(() => extractProxyGroups(proxiesMap(), coreStatus().mode));
  const providerList = computed(() => Object.values(proxyProviders()));

  const getDelay = (name: string): number | null => {
    const ov = delayOverrides()[name];
    if (typeof ov === "number") return ov;
    return getLatestDelay(proxiesMap()[name]);
  };

  const toggleCollapse = (name: string) => {
    animateLayout("ease");
    collapsed.update((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const filteredNodes = (all: string[]) => {
    const q = search().trim().toLowerCase();
    const list = q ? all.filter((n) => n.toLowerCase().includes(q)) : [...all];
    const mode = sortBy();
    if (mode === "name") {
      list.sort((a, b) => a.localeCompare(b));
    } else if (mode === "latency") {
      list.sort((a, b) => {
        const da = getDelay(a);
        const db = getDelay(b);
        const va = da && da > 0 ? da : 999999;
        const vb = db && db > 0 ? db : 999999;
        return va - vb;
      });
    }
    return list;
  };

  const handleUpdateProvider = async (name: string) => {
    updatingProvider.set(name);
    try {
      await api.updateProxyProvider(name);
      await refreshProxies();
      showToast(t("toast.providerUpdated", { name }), "success");
    } catch (err) {
      showToast(t("toast.updateFailed", { err: String(err) }), "error");
    } finally {
      updatingProvider.set(null);
    }
  };

  return {
    search,
    sortBy,
    viewStyle,
    collapsed,
    updatingProvider,
    refreshing,
    handleRefresh,
    groups,
    providerList,
    getDelay,
    toggleCollapse,
    filteredNodes,
    handleUpdateProvider,
  };
}
