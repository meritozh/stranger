import { signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import { showToast } from "../store/appStore";
import type { DnsQueryResult, IpCheckResult, SiteProbeItem } from "../types";

export type DnsType = "A" | "AAAA" | "HTTPS" | "TXT" | "CNAME";

export function createToolboxController() {
  const ipBusy = signal(false);
  const ipResult = signal<IpCheckResult | null>(null);

  const dnsDomain = signal("openai.com");
  const dnsType = signal<DnsType>("A");
  const dnsBusy = signal(false);
  const dnsResult = signal<DnsQueryResult | null>(null);

  const probeBusy = signal(false);
  const probeItems = signal<SiteProbeItem[]>([]);

  const runIpCheck = async () => {
    ipBusy.set(true);
    try {
      const res = await api.checkIp();
      ipResult.set(res);
    } catch (err) {
      showToast(t("toast.ipCheckFailed", { err: String(err) }), "error");
    } finally {
      ipBusy.set(false);
    }
  };

  const runDnsQuery = async () => {
    const dom = dnsDomain().trim();
    if (!dom) return;
    dnsBusy.set(true);
    try {
      const res = await api.dnsQuery(dom, dnsType());
      dnsResult.set(res);
    } catch (err) {
      showToast(t("toast.dnsQueryFailed", { err: String(err) }), "error");
    } finally {
      dnsBusy.set(false);
    }
  };

  const runSiteProbes = async () => {
    probeBusy.set(true);
    try {
      const res = await api.probeSites(true);
      probeItems.set(res.items);
    } catch (err) {
      showToast(t("toast.probeFailed", { err: String(err) }), "error");
    } finally {
      probeBusy.set(false);
    }
  };

  return {
    ipBusy,
    ipResult,
    dnsDomain,
    dnsType,
    dnsBusy,
    dnsResult,
    probeBusy,
    probeItems,
    runIpCheck,
    runDnsQuery,
    runSiteProbes,
  };
}
