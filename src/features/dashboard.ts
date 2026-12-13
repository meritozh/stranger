import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { extractProxyGroups } from "../api/native";
import {
  coreStatus,
  customBases,
  customProviders,
  customRuleProviders,
  mergePlanState,
  overrides,
  profiles,
  proxiesMap,
  refreshStatusAndSettings,
  refreshTelemetry,
  telemetry,
} from "../store/appStore";
import type { ProfileMeta, SubscriptionInfo } from "../types";

export interface ThroughputPoint {
  idx: number;
  downKb: number;
  upKb: number;
}

export interface SubscriptionUsageCard {
  id: string;
  name: string;
  info: SubscriptionInfo;
  pct: number;
}

export function createDashboardController() {
  const refreshing = signal(false);

  const handleRefresh = async () => {
    refreshing.set(true);
    try {
      await refreshStatusAndSettings();
      await refreshTelemetry();
    } finally {
      refreshing.set(false);
    }
  };

  const referencedProfiles = computed<ProfileMeta[]>(() => {
    const all = profiles();
    if (all.length === 0) return [];
    const byId = new Map(all.map((p) => [p.id, p]));
    const resolved = mergePlanState()?.resolved;
    if (!resolved) {
      return [all[0]];
    }
    const orderedIds: string[] = [];
    const pushId = (id: string | null | undefined) => {
      if (id && byId.has(id) && !orderedIds.includes(id)) {
        orderedIds.push(id);
      }
    };
    pushId(resolved.generalSource);
    for (const id of resolved.proxiesSources) pushId(id);
    for (const id of resolved.groupsSources) pushId(id);
    for (const id of resolved.ruleProvidersSources) pushId(id);
    for (const id of resolved.rulesSources) pushId(id);
    for (const cp of customProviders()) {
      if (cp.enabled && cp.profileId) pushId(cp.profileId);
    }
    if (orderedIds.length === 0) {
      return [all[0]];
    }
    return orderedIds
      .map((id) => byId.get(id))
      .filter((p): p is ProfileMeta => p !== undefined);
  });

  const configLabel = computed(() => {
    const refs = referencedProfiles();
    const resolved = mergePlanState()?.resolved;
    const generalBaseName = resolved?.generalSource
      ? (profiles().find((p) => p.id === resolved.generalSource)?.name ??
        customBases().find((b) => b.id === resolved.generalSource)?.name)
      : undefined;
    if (refs.length === 0) {
      return generalBaseName ?? t("dashboard.noProfileSelected");
    }
    const primaryName = generalBaseName ?? refs[0].name;
    if (refs.length > 1) {
      return t("dashboard.mergedProfilesLabel", {
        primary: primaryName,
        count: refs.length,
      });
    }
    return primaryName;
  });

  const subscriptionCards = computed<SubscriptionUsageCard[]>(() =>
    referencedProfiles()
      .filter((p): p is ProfileMeta & { subscriptionInfo: SubscriptionInfo } =>
        Boolean(p.subscriptionInfo),
      )
      .map((p) => {
        const info = p.subscriptionInfo;
        const pct = info.total
          ? Math.min(100, Math.round(((info.upload + info.download) / info.total) * 100))
          : 0;
        return { id: p.id, name: p.name, info, pct };
      }),
  );

  const enabledRuleProviders = computed(() => customRuleProviders().filter((p) => p.enabled));
  const enabledOverrides = computed(() => overrides().filter((o) => o.enabled));

  const topGroups = computed(() =>
    extractProxyGroups(proxiesMap(), coreStatus().mode).slice(0, 4),
  );

  const chartData = computed<ThroughputPoint[]>(() => {
    const hist = telemetry().history;
    const minPoints = 24;
    const rows: ThroughputPoint[] = [];
    const pad = Math.max(0, minPoints - hist.length);
    for (let i = 0; i < pad; i++) {
      rows.push({ idx: i, downKb: 0, upKb: 0 });
    }
    hist.forEach((pt, i) => {
      rows.push({
        idx: pad + i,
        downKb: Math.round((pt.down / 1024) * 10) / 10,
        upKb: Math.round((pt.up / 1024) * 10) / 10,
      });
    });
    return rows;
  });

  const maxChartY = computed(() => {
    let maxVal = 64;
    for (const r of chartData()) {
      if (r.downKb > maxVal) maxVal = r.downKb;
      if (r.upKb > maxVal) maxVal = r.upKb;
    }
    return Math.ceil(maxVal * 1.25);
  });

  return {
    refreshing,
    handleRefresh,
    configLabel,
    subscriptionCards,
    enabledRuleProviders,
    enabledOverrides,
    topGroups,
    chartData,
    maxChartY,
  };
}
