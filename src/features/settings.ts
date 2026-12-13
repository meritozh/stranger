import { effect, signal } from "nsh";
import { appSettings, RECOMMENDED_DNS, updateAppSettings } from "../store/appStore";
import type { DnsEnhancedMode, DnsOverrideConfig } from "../types";

function parseCsvList(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function createSettingsController() {
  const mixedPortText = signal(String(appSettings().mixedPort));
  const ctrlHostText = signal(appSettings().controllerHost);
  const ctrlPortText = signal(String(appSettings().controllerPort));
  const ctrlSecretText = signal(appSettings().controllerSecret);
  const testUrlText = signal(appSettings().latencyTestUrl);
  const coreRepoText = signal(appSettings().coreRepo);

  const showDnsModal = signal(false);
  const dnsMode = signal<DnsEnhancedMode>("fake-ip");
  const dnsFakeIpRange = signal(RECOMMENDED_DNS.fakeIpRange);
  const dnsIpv6 = signal(false);
  const dnsUseHosts = signal(true);
  const dnsDefaultNs = signal(RECOMMENDED_DNS.defaultNameserver.join(", "));
  const dnsNameserver = signal(RECOMMENDED_DNS.nameserver.join(", "));
  const dnsFallback = signal(RECOMMENDED_DNS.fallback.join(", "));
  const dnsFakeIpFilter = signal(RECOMMENDED_DNS.fakeIpFilter.join(", "));

  effect(() => {
    const s = appSettings();
    mixedPortText.set(String(s.mixedPort));
    ctrlHostText.set(s.controllerHost);
    ctrlPortText.set(String(s.controllerPort));
    ctrlSecretText.set(s.controllerSecret);
    testUrlText.set(s.latencyTestUrl);
    coreRepoText.set(s.coreRepo);
  });

  const openDnsModal = () => {
    const d = appSettings().dnsOverride ?? RECOMMENDED_DNS;
    dnsMode.set(d.enhancedMode === "redir-host" ? "redir-host" : "fake-ip");
    dnsFakeIpRange.set(d.fakeIpRange || RECOMMENDED_DNS.fakeIpRange);
    dnsIpv6.set(Boolean(d.ipv6));
    dnsUseHosts.set(d.useHosts !== false);
    dnsDefaultNs.set((d.defaultNameserver ?? RECOMMENDED_DNS.defaultNameserver).join(", "));
    dnsNameserver.set((d.nameserver ?? RECOMMENDED_DNS.nameserver).join(", "));
    dnsFallback.set((d.fallback ?? RECOMMENDED_DNS.fallback).join(", "));
    dnsFakeIpFilter.set((d.fakeIpFilter ?? RECOMMENDED_DNS.fakeIpFilter).join(", "));
    showDnsModal.set(true);
  };

  const resetDnsDraft = () => {
    dnsMode.set(RECOMMENDED_DNS.enhancedMode);
    dnsFakeIpRange.set(RECOMMENDED_DNS.fakeIpRange);
    dnsIpv6.set(RECOMMENDED_DNS.ipv6);
    dnsUseHosts.set(RECOMMENDED_DNS.useHosts);
    dnsDefaultNs.set(RECOMMENDED_DNS.defaultNameserver.join(", "));
    dnsNameserver.set(RECOMMENDED_DNS.nameserver.join(", "));
    dnsFallback.set(RECOMMENDED_DNS.fallback.join(", "));
    dnsFakeIpFilter.set(RECOMMENDED_DNS.fakeIpFilter.join(", "));
  };

  const saveDnsModal = async () => {
    const nextDns: DnsOverrideConfig = {
      enhancedMode: dnsMode(),
      fakeIpRange: dnsFakeIpRange().trim() || RECOMMENDED_DNS.fakeIpRange,
      ipv6: dnsIpv6(),
      useHosts: dnsUseHosts(),
      defaultNameserver: parseCsvList(dnsDefaultNs()),
      nameserver: parseCsvList(dnsNameserver()),
      fallback: parseCsvList(dnsFallback()),
      fakeIpFilter: parseCsvList(dnsFakeIpFilter()),
    };
    showDnsModal.set(false);
    await updateAppSettings({
      dnsOverrideEnabled: true,
      dnsOverride: nextDns,
    });
  };

  const saveNetworkFields = () => {
    const mixedPort = Number.parseInt(mixedPortText(), 10) || 7890;
    const controllerPort = Number.parseInt(ctrlPortText(), 10) || 9090;
    void updateAppSettings({
      mixedPort,
      controllerHost: ctrlHostText().trim() || "127.0.0.1",
      controllerPort,
      controllerSecret: ctrlSecretText(),
      latencyTestUrl: testUrlText().trim() || "https://www.gstatic.com/generate_204",
      coreRepo: coreRepoText().trim() || "meritozh/stranger-core",
    });
  };

  return {
    mixedPortText,
    ctrlHostText,
    ctrlPortText,
    ctrlSecretText,
    testUrlText,
    coreRepoText,
    showDnsModal,
    dnsMode,
    dnsFakeIpRange,
    dnsIpv6,
    dnsUseHosts,
    dnsDefaultNs,
    dnsNameserver,
    dnsFallback,
    dnsFakeIpFilter,
    openDnsModal,
    resetDnsDraft,
    saveDnsModal,
    saveNetworkFields,
  };
}
