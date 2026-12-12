import { effect, Scroll, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatVpnStatus } from "../api/native";
import {
  appSettings,
  coreStatus,
  refreshStatusAndSettings,
  updateAppSettings,
} from "../store/appStore";
import type {
  ControllerMode,
  DnsEnhancedMode,
  DnsOverrideConfig,
  LanguageChoice,
  LogLevelChoice,
  ThemeChoice,
  TunStack,
} from "../types";
import {
  ActionButton,
  Card,
  Divider,
  ModalDialog,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
  ToggleRow,
  ToggleSwitch,
} from "../ui";

const RECOMMENDED_DNS: DnsOverrideConfig = {
  enhancedMode: "fake-ip",
  fakeIpRange: "198.18.0.1/16",
  ipv6: false,
  useHosts: true,
  defaultNameserver: ["223.5.5.5", "119.29.29.29"],
  nameserver: ["https://doh.pub/dns-query", "https://dns.alidns.com/dns-query"],
  fallback: ["https://1.1.1.1/dns-query", "https://dns.google/dns-query"],
  fakeIpFilter: ["*.lan", "*.local", "+.msftconnecttest.com", "localhost.ptlogin2.qq.com"],
};

function parseCsvList(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function SettingsScreen() {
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

  return (
    <View class="flex-1">
      <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
        {/* Appearance & Language */}
        <Card class="gap-3">
          <SectionHeader title={t("settings.appearanceTitle")} />
          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("settings.languageLabel")}
            </Text>
            <SegmentedControl<LanguageChoice>
              options={[
                { value: "system", label: t("settings.langSystem") },
                { value: "zh", label: t("settings.langZh") },
                { value: "en", label: t("settings.langEn") },
              ]}
              value={() => appSettings().language ?? "system"}
              onChange={(v) => void updateAppSettings({ language: v })}
            />
          </View>
          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("settings.themeLabel")}
            </Text>
            <SegmentedControl<ThemeChoice>
              options={[
                { value: "system", label: t("settings.themeSystem") },
                { value: "light", label: t("settings.themeLight") },
                { value: "dark", label: t("settings.themeDark") },
              ]}
              value={() => appSettings().theme}
              onChange={(v) => void updateAppSettings({ theme: v })}
            />
          </View>
        </Card>

        {/* Core & Controller */}
        <Card class="gap-3">
          <SectionHeader
            title={t("settings.coreTitle")}
            subtitle={t("settings.coreSub")}
            right={
              <StatusPill
                label={
                  coreStatus().coreVersion
                    ? `v${(coreStatus().coreVersion ?? "").replace(/^v/, "")}`
                    : formatVpnStatus(coreStatus().vpnStatus)
                }
                tone={coreStatus().controllerReachable ? "success" : "neutral"}
              />
            }
          />

          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("settings.runMode")}
            </Text>
            <SegmentedControl<ControllerMode>
              options={[
                { value: "local", label: t("settings.modeLocal") },
                { value: "remote", label: t("settings.modeRemote") },
              ]}
              value={() => appSettings().controllerMode}
              onChange={(m) => void updateAppSettings({ controllerMode: m })}
            />
          </View>

          <View class="flex-row flex-wrap gap-3">
            <TextField
              label={t("settings.ctrlHost")}
              value={ctrlHostText()}
              onChange={(v) => ctrlHostText.set(v)}
              placeholder="127.0.0.1"
              class="flex-1 min-w-[200px]"
            />
            <TextField
              label={t("settings.ctrlPort")}
              value={ctrlPortText()}
              onChange={(v) => ctrlPortText.set(v)}
              placeholder="9090"
              class="flex-1 min-w-[200px]"
            />
          </View>

          <TextField
            label={t("settings.ctrlSecret")}
            value={ctrlSecretText()}
            onChange={(v) => ctrlSecretText.set(v)}
            placeholder={t("settings.ctrlSecretPlaceholder")}
            masked
          />

          <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1">
            <Text class="text-xs font-medium text-foreground">{t("settings.sharedDir")}</Text>
            <Text class="text-[11px] text-muted-foreground">
              {coreStatus().dataDir || "group.io.augite.stranger"}
            </Text>
          </View>
        </Card>

        {/* TUN & Proxy Network Options (Allow LAN, DNS Override, IPv6, Unified Delay) */}
        <Card class="gap-3">
          <SectionHeader
            title={t("settings.networkTitle")}
            subtitle={t("settings.networkSub")}
          />

          <View class="flex-row flex-wrap gap-3">
            <TextField
              label={t("settings.mixedPort")}
              value={mixedPortText()}
              onChange={(v) => mixedPortText.set(v)}
              placeholder="7890"
              class="flex-1 min-w-[200px]"
            />
            <TextField
              label={t("settings.coreRepo")}
              value={coreRepoText()}
              onChange={(v) => coreRepoText.set(v)}
              placeholder="meritozh/stranger-core"
              class="flex-1 min-w-[200px]"
            />
          </View>

          <TextField
            label={t("settings.testUrl")}
            value={testUrlText()}
            onChange={(v) => testUrlText.set(v)}
            placeholder="https://www.gstatic.com/generate_204"
          />

          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("settings.tunStack")}
            </Text>
            <SegmentedControl<TunStack>
              options={[
                { value: "gvisor", label: t("settings.stackGvisor") },
                { value: "mixed", label: t("settings.stackMixed") },
                { value: "system", label: t("settings.stackSystem") },
              ]}
              value={() => appSettings().tunStack}
              onChange={(v) => void updateAppSettings({ tunStack: v })}
            />
          </View>

          <View>
            <ToggleRow
              title={t("dashboard.onDemandTitle")}
              description={t("settings.onDemandDesc")}
              checked={appSettings().vpnOnDemand}
              onChange={(v) => void updateAppSettings({ vpnOnDemand: v })}
            />
            <Divider />
            <ToggleRow
              title={t("settings.allowLanTitle")}
              description={t("settings.allowLanDesc")}
              checked={appSettings().allowLan}
              onChange={(v) => void updateAppSettings({ allowLan: v })}
            />
            <Divider />
            <View class="flex-row items-center justify-between gap-3 py-2.5">
              <View class="flex-1 gap-0.5">
                <Text class="text-[13px] font-medium text-foreground">
                  {t("settings.dnsOverrideTitle")}
                </Text>
                <Text class="text-xs text-muted-foreground">
                  {t("settings.dnsOverrideDesc", {
                    mode:
                      (appSettings().dnsOverride?.enhancedMode ?? "fake-ip") === "redir-host"
                        ? "Redir-Host"
                        : "Fake-IP",
                    ns: (appSettings().dnsOverride?.nameserver ?? RECOMMENDED_DNS.nameserver).length,
                    fb: (appSettings().dnsOverride?.fallback ?? RECOMMENDED_DNS.fallback).length,
                  })}
                </Text>
              </View>
              <View class="flex-row items-center gap-2.5">
                <ActionButton
                  label={t("settings.dnsConfigure")}
                  icon="settings"
                  size="sm"
                  onPress={openDnsModal}
                />
                <ToggleSwitch
                  checked={Boolean(appSettings().dnsOverrideEnabled)}
                  accessibilityLabel={t("settings.dnsOverrideTitle")}
                  onChange={(v) => void updateAppSettings({ dnsOverrideEnabled: v })}
                />
              </View>
            </View>
            <Divider />
            <ToggleRow
              title={t("settings.ipv6Title")}
              description={t("settings.ipv6Desc")}
              checked={appSettings().ipv6}
              onChange={(v) => void updateAppSettings({ ipv6: v })}
            />
            <Divider />
            <ToggleRow
              title={t("settings.unifiedDelayTitle")}
              description={t("settings.unifiedDelayDesc")}
              checked={appSettings().unifiedDelay !== false}
              onChange={(v) => void updateAppSettings({ unifiedDelay: v })}
            />
          </View>

          <View class="flex-row justify-end gap-2">
            <ActionButton
              label={t("nav.refreshStatus")}
              icon="refresh"
              size="sm"
              onPress={() => void refreshStatusAndSettings()}
            />
            <ActionButton
              label={t("settings.saveNetwork")}
              variant="primary"
              size="sm"
              onPress={saveNetworkFields}
            />
          </View>
        </Card>

        {/* Logs: Log Level + Retention Limits */}
        <Card class="gap-3">
          <SectionHeader
            title={t("settings.logRetentionTitle")}
            subtitle={t("settings.logRetentionSub")}
          />

          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("settings.logLevelLabel")}
            </Text>
            <SegmentedControl<LogLevelChoice>
              compact
              options={[
                { value: "debug", label: "Debug" },
                { value: "info", label: "Info" },
                { value: "warning", label: "Warning" },
                { value: "error", label: "Error" },
                { value: "silent", label: "Silent" },
              ]}
              value={() => (appSettings().logLevel as LogLevelChoice) || "info"}
              onChange={(v) => void updateAppSettings({ logLevel: v })}
            />
            <Text class="text-[11px] text-muted-foreground">
              {t("settings.logLevelDesc")}
            </Text>
          </View>

          <Divider />

          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("settings.logMaxEntriesLabel")}
            </Text>
            <SegmentedControl<"500" | "1000" | "2000">
              options={[
                { value: "500", label: t("settings.logEntriesOpt", { count: 500 }) },
                { value: "1000", label: t("settings.logEntriesOpt", { count: 1000 }) },
                { value: "2000", label: t("settings.logEntriesOpt", { count: 2000 }) },
              ]}
              value={() => {
                const n = appSettings().logMaxEntries;
                if (n <= 500) return "500";
                if (n >= 2000) return "2000";
                return "1000";
              }}
              onChange={(v) => void updateAppSettings({ logMaxEntries: Number(v) })}
            />
          </View>
          <View class="gap-1.5">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("settings.logMaxDiskLabel")}
            </Text>
            <SegmentedControl<"2" | "4" | "10">
              options={[
                { value: "2", label: t("settings.logDiskOpt", { mb: 2 }) },
                { value: "4", label: t("settings.logDiskOpt", { mb: 4 }) },
                { value: "10", label: t("settings.logDiskOpt", { mb: 10 }) },
              ]}
              value={() => {
                const mb = appSettings().logMaxDiskMb;
                if (mb <= 2) return "2";
                if (mb >= 10) return "10";
                return "4";
              }}
              onChange={(v) => void updateAppSettings({ logMaxDiskMb: Number(v) })}
            />
          </View>
        </Card>

        {/* About */}
        <Card class="gap-1">
          <Text class="text-xs font-semibold text-foreground">
            {t("settings.aboutTitle")}
          </Text>
          <Text class="text-[11px] text-muted-foreground">
            {t("settings.aboutDesc", { repo: appSettings().coreRepo })}
          </Text>
        </Card>
      </Scroll>

      {/* Visual DNS Override Configuration Modal */}
      <ModalDialog
        open={showDnsModal()}
        onClose={() => showDnsModal.set(false)}
        maxWidthClass="max-w-xl"
        accessibilityLabel={t("settings.dnsModalTitle")}
      >
        <SectionHeader
          title={t("settings.dnsModalTitle")}
          subtitle={t("settings.dnsModalSub")}
        />

        <View class="gap-3">
          <View class="flex-row items-end gap-3">
            <View class="flex-1 gap-1.5">
              <Text class="text-xs font-medium text-muted-foreground">
                {t("settings.dnsEnhancedMode")}
              </Text>
              <SegmentedControl<DnsEnhancedMode>
                compact
                options={[
                  { value: "fake-ip", label: "Fake-IP" },
                  { value: "redir-host", label: "Redir-Host" },
                ]}
                value={dnsMode}
                onChange={(v) => dnsMode.set(v)}
              />
            </View>
            <View class="w-44">
              <TextField
                label={t("settings.dnsFakeIpRange")}
                value={dnsFakeIpRange()}
                onChange={(v) => dnsFakeIpRange.set(v)}
                placeholder="198.18.0.1/16"
              />
            </View>
          </View>

          <View class="flex-row items-center gap-6 py-0.5">
            <View class="flex-row items-center gap-2.5">
              <ToggleSwitch
                checked={dnsIpv6()}
                accessibilityLabel={t("settings.dnsIpv6Label")}
                onChange={(v) => dnsIpv6.set(v)}
              />
              <Text class="text-xs font-medium text-foreground">
                {t("settings.dnsIpv6Label")}
              </Text>
            </View>
            <View class="flex-row items-center gap-2.5">
              <ToggleSwitch
                checked={dnsUseHosts()}
                accessibilityLabel={t("settings.dnsUseHostsLabel")}
                onChange={(v) => dnsUseHosts.set(v)}
              />
              <Text class="text-xs font-medium text-foreground">
                {t("settings.dnsUseHostsLabel")}
              </Text>
            </View>
          </View>

          <TextField
            label={t("settings.dnsDefaultNs")}
            value={dnsDefaultNs()}
            onChange={(v) => dnsDefaultNs.set(v)}
            placeholder="223.5.5.5, 119.29.29.29"
          />
          <TextField
            label={t("settings.dnsNameserver")}
            value={dnsNameserver()}
            onChange={(v) => dnsNameserver.set(v)}
            placeholder="https://doh.pub/dns-query, https://dns.alidns.com/dns-query"
          />
          <TextField
            label={t("settings.dnsFallback")}
            value={dnsFallback()}
            onChange={(v) => dnsFallback.set(v)}
            placeholder="https://1.1.1.1/dns-query, https://dns.google/dns-query"
          />
          <TextField
            label={t("settings.dnsFakeIpFilter")}
            value={dnsFakeIpFilter()}
            onChange={(v) => dnsFakeIpFilter.set(v)}
            placeholder="*.lan, *.local, +.msftconnecttest.com"
          />
        </View>

        <View class="flex-row items-center justify-between gap-2 pt-1">
          <ActionButton
            label={t("settings.dnsResetDefault")}
            size="sm"
            onPress={resetDnsDraft}
          />
          <View class="flex-row items-center gap-2">
            <ActionButton
              label={t("common.cancel")}
              onPress={() => showDnsModal.set(false)}
            />
            <ActionButton
              label={t("settings.dnsSaveApply")}
              variant="primary"
              onPress={() => void saveDnsModal()}
            />
          </View>
        </View>
      </ModalDialog>
    </View>
  );
}