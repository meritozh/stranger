import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { extractProxyGroups } from "../api/native";
import {
  activeProfileId,
  coreStatus,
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

  const activeProfile = computed<ProfileMeta | null>(() => {
    const all = profiles();
    if (all.length === 0) return null;
    const aid = activeProfileId();
    return all.find((p) => p.id === aid) ?? all[0];
  });

  const configLabel = computed(() => {
    const active = activeProfile();
    return active?.name ?? t("dashboard.noProfileSelected");
  });

  const subscriptionCards = computed<SubscriptionUsageCard[]>(() => {
    const all = profiles();
    const active = activeProfile();
    const ordered = active
      ? [active, ...all.filter((p) => p.id !== active.id)]
      : all;
    return ordered
      .filter((p): p is ProfileMeta & { subscriptionInfo: SubscriptionInfo } =>
        Boolean(p.subscriptionInfo),
      )
      .map((p) => {
        const info = p.subscriptionInfo;
        const pct = info.total
          ? Math.min(100, Math.round(((info.upload + info.download) / info.total) * 100))
          : 0;
        return { id: p.id, name: p.name, info, pct };
      });
  });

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
    enabledOverrides,
    topGroups,
    chartData,
    maxChartY,
  };
}