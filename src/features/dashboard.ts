import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { extractProxyGroups, formatTimeAgo } from "../api/native";
import {
  activeProfileId,
  coreStatus,
  overrides,
  profiles,
  proxiesMap,
  proxyProviders,
  refreshStatusAndSettings,
  refreshTelemetry,
  telemetry,
} from "../store/appStore";
import type { ProfileMeta, ProxyProviderItem, SubscriptionInfo } from "../types";

export interface ThroughputPoint {
  idx: number;
  downKb: number;
  upKb: number;
}

export interface SubscriptionUsageCard {
  id: string;
  name: string;
  badge?: string;
  info: SubscriptionInfo | null;
  pct: number;
  meta?: string;
}

export function normalizeProviderSubInfo(
  raw: ProxyProviderItem["subscriptionInfo"],
): SubscriptionInfo | null {
  if (!raw) return null;
  const upload = raw.Upload ?? raw.upload ?? 0;
  const download = raw.Download ?? raw.download ?? 0;
  const total = raw.Total ?? raw.total ?? 0;
  const expire = raw.Expire ?? raw.expire ?? 0;
  if (upload <= 0 && download <= 0 && total <= 0 && expire <= 0) return null;
  return { upload, download, total, expire };
}

function providerUpdatedEpoch(p: ProxyProviderItem): number {
  if (typeof p.updatedAtEpoch === "number" && p.updatedAtEpoch > 0) {
    return p.updatedAtEpoch;
  }
  if (p.updatedAt) {
    const ms = Date.parse(p.updatedAt);
    if (Number.isFinite(ms) && ms > 0) {
      return Math.floor(ms / 1000);
    }
  }
  return 0;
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
    const cards: SubscriptionUsageCard[] = [];
    const all = profiles();
    const active = activeProfile();
    const ordered = active
      ? [active, ...all.filter((p) => p.id !== active.id)]
      : all;

    for (const p of ordered) {
      if (!p.subscriptionInfo) continue;
      const info = p.subscriptionInfo;
      const pct = info.total
        ? Math.min(100, Math.round(((info.upload + info.download) / info.total) * 100))
        : 0;
      cards.push({ id: p.id, name: p.name, info, pct });
    }

    for (const prov of Object.values(proxyProviders())) {
      const vehicle = (prov.vehicleType ?? "HTTP").toUpperCase();
      if (vehicle !== "HTTP") continue;
      const info = normalizeProviderSubInfo(prov.subscriptionInfo);
      const pct =
        info && info.total > 0
          ? Math.min(100, Math.round(((info.upload + info.download) / info.total) * 100))
          : 0;
      const nodeCount = prov.proxies?.length ?? 0;
      const epoch = providerUpdatedEpoch(prov);
      const meta = t("dashboard.providerStatusMeta", {
        count: nodeCount,
        time: formatTimeAgo(epoch),
      });
      cards.push({
        id: `provider:${prov.name}`,
        name: prov.name,
        badge: t("dashboard.providerBadge"),
        info,
        pct,
        meta,
      });
    }

    return cards;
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