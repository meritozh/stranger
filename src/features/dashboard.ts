import { computed, signal } from "nsh";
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

export interface ThroughputPoint {
  idx: number;
  downKb: number;
  upKb: number;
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

  const activeProfile = computed(() => {
    const id = activeProfileId();
    return profiles().find((p) => p.id === id) ?? profiles()[0] ?? null;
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

  const subUsagePct = computed(() => {
    const info = activeProfile()?.subscriptionInfo;
    if (!info || !info.total) return null;
    const used = info.upload + info.download;
    return Math.min(100, Math.round((used / info.total) * 100));
  });

  return {
    refreshing,
    handleRefresh,
    activeProfile,
    enabledOverrides,
    topGroups,
    chartData,
    maxChartY,
    subUsagePct,
  };
}
