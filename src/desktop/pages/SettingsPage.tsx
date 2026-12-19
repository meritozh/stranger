import { Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { formatVpnStatus } from "../../api/native";
import { DnsOverrideModal } from "../../components/DnsOverrideModal";
import { LanSyncModal } from "../../components/LanSyncModal";
import { createSettingsController } from "../../features/settings";
import {
  appSettings,
  coreStatus,
  DEFAULT_TRAFFIC_MONITOR,
  isIOS,
  RECOMMENDED_DNS,
  unignoreTrafficAlertKey,
  updateAppSettings,
} from "../../store/appStore";
import type {
  FindProcessMode,
  LanguageChoice,
  LogLevelChoice,
  ThemeChoice,
} from "../../types";
import {
  ActionButton,
  animateLayout,
  Card,
  Divider,
  Icon,
  ProgressBar,
  SectionHeader,
  SelectRow,
  StatusPill,
  TextField,
  ToggleRow,
  ToggleSwitch,
} from "../../ui";

export function SettingsPage() {
  const ctrl = createSettingsController();
  const advancedOpen = signal(false);

  const toggleAdvanced = () => {
    animateLayout("ease");
    advancedOpen.update((v) => !v);
  };

  return (
    <View class="flex-1">
      <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
        {/* Card 1: General */}
        <Card class="gap-1">
          <SectionHeader title={t("settings.generalTitle")} />
          <View class="pt-1">
            <SelectRow<LanguageChoice>
              title={t("settings.languageLabel")}
              options={[
                { value: "system", label: t("settings.langSystem") },
                { value: "zh", label: t("settings.langZh") },
                { value: "en", label: t("settings.langEn") },
              ]}
              value={() => appSettings().language ?? "system"}
              onChange={(v) => void updateAppSettings({ language: v })}
            />
            <Divider />
            <SelectRow<ThemeChoice>
              title={t("settings.themeLabel")}
              options={[
                { value: "system", label: t("settings.themeSystem") },
                { value: "light", label: t("settings.themeLight") },
                { value: "dark", label: t("settings.themeDark") },
              ]}
              value={() => appSettings().theme}
              onChange={(v) => void updateAppSettings({ theme: v })}
            />
            <Divider />
            <ToggleRow
              title={t("settings.launchAtLoginTitle")}
              description={t("settings.launchAtLoginDesc")}
              checked={ctrl.launchAtLogin()}
              onChange={(v) => void ctrl.toggleLaunchAtLogin(v)}
            />
            <Divider />
            <ToggleRow
              title={t("settings.closeToTrayTitle")}
              description={t("settings.closeToTrayDesc")}
              checked={appSettings().closeToTray !== false}
              onChange={(v) => void updateAppSettings({ closeToTray: v })}
            />
          </View>
        </Card>

        {/* Card 2: Network & Sync */}
        <Card class="gap-1">
          <SectionHeader title={t("settings.networkSyncTitle")} />
          <View class="pt-1">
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
            <ToggleRow
              title={t("settings.ipv6Title")}
              description={t("settings.ipv6Desc")}
              checked={appSettings().ipv6}
              onChange={(v) => void updateAppSettings({ ipv6: v })}
            />
            <Divider />
            <ToggleRow
              title={t("settings.monitorEnabledTitle")}
              description={t("settings.trafficMonitorSub")}
              checked={(appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).enabled}
              onChange={(v) => void ctrl.updateTrafficMonitor({ enabled: v })}
            />
            <If when={(appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).enabled}>
              <Divider />
              <ToggleRow
                title={t("settings.monitorNotifyTitle")}
                description={t("settings.monitorNotifyDesc")}
                checked={(appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).notifySystem}
                onChange={(v) => void ctrl.updateTrafficMonitor({ notifySystem: v })}
              />
            </If>
            <Divider />
            <View class="flex-row items-center justify-between gap-3 py-2.5">
              <View class="flex-1 gap-0.5">
                <Text class="text-[13px] font-medium text-foreground">
                  {t("settings.lanSyncTitle")}
                </Text>
                <Text class="text-xs text-muted-foreground">
                  {t("settings.lanSyncSub")}
                </Text>
              </View>
              <ActionButton
                label={t("settings.lanSyncStartBtn")}
                icon="network"
                variant="primary"
                size="sm"
                busy={ctrl.syncBusy()}
                onPress={() => void ctrl.openLanSyncModal()}
              />
            </View>
          </View>
        </Card>

        {/* Card 3: CLI & About */}
        <Card class="gap-3">
          <SectionHeader
            title={t("settings.cliAboutTitle")}
            right={<StatusPill label={`v${ctrl.currentVersion}`} tone="primary" />}
          />

          <If when={ctrl.cliStatus()?.supported}>
            <View class="gap-2">
              <View class="flex-row items-center justify-between gap-3 flex-wrap">
                <View class="flex-1 min-w-[200px] gap-0.5">
                  <View class="flex-row items-center gap-2 flex-wrap">
                    <Text class="text-[13px] font-medium text-foreground">
                      {t("settings.cliTitle")}
                    </Text>
                    <StatusPill
                      label={
                        ctrl.cliStatus()?.installed
                          ? ctrl.cliStatus()?.needsUpdate
                            ? t("settings.cliStatusOutdated")
                            : t("settings.cliStatusInstalled", {
                                version:
                                  ctrl.cliStatus()?.installedVersion ??
                                  ctrl.cliStatus()?.bundledVersion ??
                                  ctrl.currentVersion,
                              })
                          : t("settings.cliStatusNotInstalled")
                      }
                      tone={
                        ctrl.cliStatus()?.installed
                          ? ctrl.cliStatus()?.needsUpdate
                            ? "warning"
                            : "success"
                          : "neutral"
                      }
                    />
                  </View>
                  <Text class="text-xs text-muted-foreground">
                    {ctrl.cliStatus()?.installed && ctrl.cliStatus()?.installPath
                      ? ctrl.cliStatus()?.installPath ?? ""
                      : t("settings.cliSub")}
                  </Text>
                </View>

                <View class="flex-row items-center gap-1.5 flex-wrap">
                  <If
                    when={ctrl.cliStatus()?.installed}
                    else={
                      <ActionButton
                        label={t("settings.cliInstallBtn")}
                        icon="terminal"
                        variant="primary"
                        size="sm"
                        disabled={!ctrl.cliStatus()?.bundled}
                        busy={ctrl.cliBusy()}
                        onPress={() => void ctrl.handleInstallCli()}
                      />
                    }
                  >
                    <If when={ctrl.cliStatus()?.needsUpdate}>
                      <ActionButton
                        label={t("settings.cliUpdateBtn")}
                        icon="refresh"
                        variant="primary"
                        size="sm"
                        disabled={!ctrl.cliStatus()?.bundled}
                        busy={ctrl.cliBusy()}
                        onPress={() => void ctrl.handleInstallCli()}
                      />
                    </If>
                    <ActionButton
                      label={t("settings.cliCopyExampleBtn")}
                      size="sm"
                      onPress={() => void ctrl.handleCopyCliQuickstart()}
                    />
                    <If when={!ctrl.cliStatus()?.pathInEnv}>
                      <ActionButton
                        label={t("settings.cliCopyPathBtn")}
                        size="sm"
                        onPress={() => void ctrl.handleCopyCliPathExport()}
                      />
                    </If>
                    <ActionButton
                      label={t("settings.cliUninstallBtn")}
                      variant="danger"
                      size="sm"
                      busy={ctrl.cliBusy()}
                      onPress={() => void ctrl.handleUninstallCli()}
                    />
                  </If>
                </View>
              </View>

              <If when={ctrl.cliStatus()?.installed && !ctrl.cliStatus()?.pathInEnv}>
                <Text class="text-[11px] text-warning">
                  {t("settings.cliPathHint", {
                    dir: ctrl.cliStatus()?.dirPath ?? "~/.local/bin",
                  })}
                </Text>
              </If>
              <If when={!ctrl.cliStatus()?.bundled}>
                <Text class="text-[11px] text-muted-foreground">
                  {t("settings.cliNotBundledHint")}
                </Text>
              </If>
            </View>
            <Divider />
          </If>

          <View class="flex-row items-center gap-2 flex-wrap">
            <ActionButton
              label={t("settings.checkUpdate")}
              icon="refresh"
              variant="primary"
              size="sm"
              busy={ctrl.checkingUpdate()}
              onPress={() => void ctrl.handleCheckUpdate()}
            />
            <ActionButton
              label={t("settings.exportDiag")}
              icon="wrench"
              size="sm"
              onPress={() => void ctrl.handleCopyDiagnosticReport()}
            />
            <ActionButton
              label={t("settings.openConfigDir")}
              icon="layers"
              size="sm"
              onPress={() => void ctrl.handleOpenDir("config")}
            />
            <ActionButton
              label={t("settings.openLogsDir")}
              icon="terminal"
              size="sm"
              onPress={() => void ctrl.handleOpenDir("logs")}
            />
          </View>

          <If when={ctrl.availableUpdate()}>
            {(upd) => (
              <View class="rounded-(--radius) border border-primary/35 bg-primary/8 p-3 gap-2">
                <View class="flex-row items-center justify-between gap-2 flex-wrap">
                  <Text class="text-[13px] font-semibold text-foreground">
                    {t("settings.updateFoundTitle", { version: upd().version })}
                  </Text>
                  <View class="flex-row items-center gap-2">
                    <If
                      when={upd().canInstall}
                      else={
                        <ActionButton
                          label={t("settings.updateOpenLink")}
                          variant="primary"
                          size="sm"
                          onPress={() => void ctrl.handleOpenUpdateUrl()}
                        />
                      }
                    >
                      <ActionButton
                        label={t("settings.updateDownloadInstall")}
                        variant="primary"
                        size="sm"
                        busy={ctrl.downloadingUpdate()}
                        onPress={() => void ctrl.handleDownloadAndInstall(false)}
                      />
                      <ActionButton
                        label={t("settings.updateInstallQuitBtn")}
                        size="sm"
                        busy={ctrl.downloadingUpdate()}
                        onPress={() => void ctrl.handleDownloadAndInstall(true)}
                      />
                    </If>
                  </View>
                </View>
                <If when={upd().notes}>
                  <Text class="text-xs text-muted-foreground">{upd().notes}</Text>
                </If>
                <If when={ctrl.downloadingUpdate()}>
                  <View class="gap-1">
                    <Text class="text-[11px] text-primary tabular-nums">
                      {t("settings.updateDownloading", { pct: ctrl.downloadPct() })}
                    </Text>
                    <ProgressBar value={ctrl.downloadPct()} />
                  </View>
                </If>
              </View>
            )}
          </If>
        </Card>

        {/* Collapsible Card 4: Advanced Settings */}
        <Card class="p-0 overflow-hidden">
          <Button
            testID="settings-advanced-toggle"
            onPress={toggleAdvanced}
            class="px-4 py-3.5 flex-row items-center justify-between gap-3 hover:bg-accent/50 transition-colors duration-150"
          >
            <View class="flex-1 min-w-0 gap-0.5 items-start">
              <Text class="text-[14px] font-semibold text-foreground">
                {t("settings.advancedToggleTitle")}
              </Text>
              <Text class="text-xs text-muted-foreground">
                {t("settings.advancedToggleSub")}
              </Text>
            </View>
            <Icon
              name={advancedOpen() ? "chevronDown" : "chevronRight"}
              size={15}
              tone="muted"
            />
          </Button>

          <If when={advancedOpen()}>
            <View class="px-4 pb-4 gap-4 border-t border-border pt-4">
              {/* Group A: DNS & Tunnel Options */}
              <View class="gap-2">
                <Text class="text-xs font-semibold text-muted-foreground">
                  {t("settings.advancedDnsTunnelSection")}
                </Text>
                <View>
                  <View class="flex-row items-center justify-between gap-3 py-2.5">
                    <View class="flex-1 gap-0.5">
                      <Text class="text-[13px] font-medium text-foreground">
                        {t("settings.dnsOverrideTitle")}
                      </Text>
                      <Text class="text-xs text-muted-foreground">
                        {t("settings.dnsOverrideDesc", {
                          mode:
                            (appSettings().dnsOverride?.enhancedMode ?? "fake-ip") ===
                            "redir-host"
                              ? "Redir-Host"
                              : "Fake-IP",
                          ns: (
                            appSettings().dnsOverride?.nameserver ?? RECOMMENDED_DNS.nameserver
                          ).length,
                          fb: (
                            appSettings().dnsOverride?.fallback ?? RECOMMENDED_DNS.fallback
                          ).length,
                        })}
                      </Text>
                    </View>
                    <View class="flex-row items-center gap-2.5">
                      <ActionButton
                        label={t("settings.dnsConfigure")}
                        icon="settings"
                        size="sm"
                        onPress={ctrl.openDnsModal}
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
                    title={t("settings.autoCloseConnsTitle")}
                    description={t("settings.autoCloseConnsDesc")}
                    checked={appSettings().autoCloseConnections !== false}
                    onChange={(v) => void updateAppSettings({ autoCloseConnections: v })}
                  />
                  <Divider />
                  <ToggleRow
                    title={t("settings.unifiedDelayTitle")}
                    description={t("settings.unifiedDelayDesc")}
                    checked={appSettings().unifiedDelay !== false}
                    onChange={(v) => void updateAppSettings({ unifiedDelay: v })}
                  />
                  <Divider />
                  <ToggleRow
                    title={t("settings.snifferTitle")}
                    description={t("settings.snifferDesc")}
                    checked={appSettings().snifferEnabled !== false}
                    onChange={(v) => void updateAppSettings({ snifferEnabled: v })}
                  />
                  <Divider />
                  <ToggleRow
                    title={t("settings.startMinimizedTitle")}
                    description={t("settings.startMinimizedDesc")}
                    checked={Boolean(appSettings().startMinimized)}
                    onChange={(v) => void updateAppSettings({ startMinimized: v })}
                  />
                </View>

                <View class="flex-row flex-wrap gap-3 pt-1">
                  <TextField
                    label={t("settings.mixedPort")}
                    value={ctrl.mixedPortText()}
                    onChange={(v) => ctrl.mixedPortText.set(v)}
                    placeholder="7890"
                    class="w-36"
                  />
                  <TextField
                    label={t("settings.testUrl")}
                    value={ctrl.testUrlText()}
                    onChange={(v) => ctrl.testUrlText.set(v)}
                    placeholder="https://www.gstatic.com/generate_204"
                    class="flex-1 min-w-[220px]"
                  />
                  <If when={!isIOS}>
                    <TextField
                      label={t("settings.coreRepo")}
                      value={ctrl.coreRepoText()}
                      onChange={(v) => ctrl.coreRepoText.set(v)}
                      placeholder="meritozh/stranger-core"
                      class="w-52"
                    />
                  </If>
                </View>
                <View class="flex-row justify-end">
                  <ActionButton
                    label={t("settings.saveNetwork")}
                    variant="primary"
                    size="sm"
                    onPress={ctrl.saveNetworkFields}
                  />
                </View>
              </View>

              <Divider />

              {/* Group B: Geo Databases & Kernel */}
              <View class="gap-3">
                <Text class="text-xs font-semibold text-muted-foreground">
                  {t("settings.advancedGeoKernelSection")}
                </Text>

                <View>
                  <View class="flex-row items-center justify-between gap-3 py-2.5">
                    <View class="flex-1 gap-0.5">
                      <Text class="text-[13px] font-medium text-foreground">
                        {t("settings.geoAutoUpdateTitle")}
                      </Text>
                      <Text class="text-xs text-muted-foreground">
                        {t("settings.geoAutoUpdateDesc")}
                      </Text>
                    </View>
                    <View class="flex-row items-center gap-2.5">
                      <ActionButton
                        label={t("settings.geoUpdateNow")}
                        icon="refresh"
                        size="sm"
                        busy={ctrl.updatingGeo()}
                        disabled={!coreStatus().running}
                        onPress={() => void ctrl.handleUpdateGeo()}
                      />
                      <ToggleSwitch
                        checked={appSettings().geoAutoUpdate !== false}
                        accessibilityLabel={t("settings.geoAutoUpdateTitle")}
                        onChange={(v) => void updateAppSettings({ geoAutoUpdate: v })}
                      />
                    </View>
                  </View>
                  <If when={appSettings().geoAutoUpdate !== false}>
                    <Divider />
                    <SelectRow<"24" | "72" | "168" | "720">
                      title={t("settings.geoUpdateIntervalLabel")}
                      options={[
                        { value: "24", label: t("settings.geoInterval24h") },
                        { value: "72", label: t("settings.geoInterval72h") },
                        { value: "168", label: t("settings.geoInterval168h") },
                        { value: "720", label: t("settings.geoInterval720h") },
                      ]}
                      value={() => {
                        const h = appSettings().geoUpdateInterval ?? 168;
                        if (h <= 24) return "24";
                        if (h <= 72) return "72";
                        if (h <= 168) return "168";
                        return "720";
                      }}
                      onChange={(v) => void updateAppSettings({ geoUpdateInterval: Number(v) })}
                      widthClass="w-40"
                    />
                  </If>
                  <Divider />
                  <SelectRow<FindProcessMode>
                    title={t("settings.findProcessModeLabel")}
                    options={[
                      { value: "strict", label: t("settings.findProcessStrict") },
                      { value: "always", label: t("settings.findProcessAlways") },
                      { value: "off", label: t("settings.findProcessOff") },
                    ]}
                    value={() => (appSettings().findProcessMode as FindProcessMode) || "strict"}
                    onChange={(v) => void updateAppSettings({ findProcessMode: v })}
                    widthClass="w-48"
                  />
                </View>

                <View class="flex-row flex-wrap gap-3">
                  <TextField
                    label={t("settings.httpPortLabel")}
                    value={ctrl.httpPortText()}
                    onChange={(v) => ctrl.httpPortText.set(v)}
                    placeholder="0"
                    class="w-44"
                  />
                  <TextField
                    label={t("settings.socksPortLabel")}
                    value={ctrl.socksPortText()}
                    onChange={(v) => ctrl.socksPortText.set(v)}
                    placeholder="0"
                    class="w-44"
                  />
                  <TextField
                    label={t("settings.authLabel")}
                    value={ctrl.authText()}
                    onChange={(v) => ctrl.authText.set(v)}
                    placeholder={t("settings.authPlaceholder")}
                    class="flex-1 min-w-[220px]"
                  />
                </View>

                <TextField
                  label={t("settings.tunExcludedLabel")}
                  value={ctrl.tunExcludedText()}
                  onChange={(v) => ctrl.tunExcludedText.set(v)}
                  placeholder={t("settings.tunExcludedPlaceholder")}
                />

                <Text class="text-xs font-medium text-muted-foreground">
                  {t("settings.geoxTitle")}
                </Text>
                <View class="flex-row flex-wrap gap-3">
                  <TextField
                    label={t("settings.geoxMmdbLabel")}
                    value={ctrl.geoxMmdbText()}
                    onChange={(v) => ctrl.geoxMmdbText.set(v)}
                    placeholder="https://..."
                    class="flex-1 min-w-[240px]"
                  />
                  <TextField
                    label={t("settings.geoxGeoipLabel")}
                    value={ctrl.geoxGeoipText()}
                    onChange={(v) => ctrl.geoxGeoipText.set(v)}
                    placeholder="https://..."
                    class="flex-1 min-w-[240px]"
                  />
                  <TextField
                    label={t("settings.geoxGeositeLabel")}
                    value={ctrl.geoxGeositeText()}
                    onChange={(v) => ctrl.geoxGeositeText.set(v)}
                    placeholder="https://..."
                    class="flex-1 min-w-[240px]"
                  />
                  <TextField
                    label={t("settings.geoxAsnLabel")}
                    value={ctrl.geoxAsnText()}
                    onChange={(v) => ctrl.geoxAsnText.set(v)}
                    placeholder="https://..."
                    class="flex-1 min-w-[240px]"
                  />
                </View>

                <View class="flex-row justify-end">
                  <ActionButton
                    label={t("settings.saveAdvancedKernel")}
                    variant="primary"
                    size="sm"
                    onPress={ctrl.saveAdvancedKernelFields}
                  />
                </View>
              </View>

              <Divider />

              {/* Group C: Traffic Monitor Thresholds */}
              <View class="gap-1">
                <Text class="text-xs font-semibold text-muted-foreground pb-1">
                  {t("settings.advancedMonitorSection")}
                </Text>
                <ToggleRow
                  title={t("settings.monitorProxyOnlyTitle")}
                  description={t("settings.monitorProxyOnlyDesc")}
                  checked={(appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).proxyOnly}
                  onChange={(v) => void ctrl.updateTrafficMonitor({ proxyOnly: v })}
                />
                <Divider />
                <SelectRow<"30" | "60" | "120" | "300">
                  title={t("settings.monitorWindowLabel")}
                  options={[
                    { value: "30", label: t("settings.monitorWindowOpt", { secs: 30 }) },
                    { value: "60", label: t("settings.monitorWindowOpt", { secs: 60 }) },
                    { value: "120", label: t("settings.monitorWindowOpt", { secs: 120 }) },
                    { value: "300", label: t("settings.monitorWindowOpt", { secs: 300 }) },
                  ]}
                  value={() => {
                    const s = (appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).windowSecs;
                    if (s <= 30) return "30";
                    if (s <= 60) return "60";
                    if (s <= 120) return "120";
                    return "300";
                  }}
                  onChange={(v) => void ctrl.updateTrafficMonitor({ windowSecs: Number(v) })}
                  widthClass="w-36"
                />
                <Divider />
                <SelectRow<"20" | "50" | "100" | "200">
                  title={t("settings.monitorThresholdLabel")}
                  options={[
                    { value: "20", label: t("settings.monitorThresholdOpt", { mb: 20 }) },
                    { value: "50", label: t("settings.monitorThresholdOpt", { mb: 50 }) },
                    { value: "100", label: t("settings.monitorThresholdOpt", { mb: 100 }) },
                    { value: "200", label: t("settings.monitorThresholdOpt", { mb: 200 }) },
                  ]}
                  value={() => {
                    const mb = (appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).thresholdMb;
                    if (mb <= 20) return "20";
                    if (mb <= 50) return "50";
                    if (mb <= 100) return "100";
                    return "200";
                  }}
                  onChange={(v) => void ctrl.updateTrafficMonitor({ thresholdMb: Number(v) })}
                  widthClass="w-36"
                />
                <Divider />
                <SelectRow<"30" | "60" | "180" | "360">
                  title={t("settings.monitorCooldownLabel")}
                  options={[
                    { value: "30", label: t("settings.monitorCooldownOpt", { mins: 30 }) },
                    { value: "60", label: t("settings.monitorCooldownOpt", { mins: 60 }) },
                    { value: "180", label: t("settings.monitorCooldownOpt", { mins: 180 }) },
                    { value: "360", label: t("settings.monitorCooldownOpt", { mins: 360 }) },
                  ]}
                  value={() => {
                    const m = (appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).cooldownMins;
                    if (m <= 30) return "30";
                    if (m <= 60) return "60";
                    if (m <= 180) return "180";
                    return "360";
                  }}
                  onChange={(v) => void ctrl.updateTrafficMonitor({ cooldownMins: Number(v) })}
                  widthClass="w-36"
                />

                <If
                  when={
                    ((appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).ignoredKeys ?? [])
                      .length > 0
                  }
                >
                  <View class="pt-2 gap-1.5">
                    <Divider />
                    <Text class="pt-1.5 text-xs font-medium text-muted-foreground">
                      {t("settings.monitorIgnoredTitle")}
                    </Text>
                    <View>
                      <Each
                        of={(appSettings().trafficMonitor ?? DEFAULT_TRAFFIC_MONITOR).ignoredKeys ?? []}
                        key={(k) => k}
                      >
                        {(item, idx) => (
                          <View>
                            <If when={idx() > 0}>
                              <Divider />
                            </If>
                            <View class="flex-row items-center justify-between gap-2 py-2">
                              <Text class="flex-1 min-w-0 line-clamp-1 text-xs font-mono text-foreground">
                                {item()}
                              </Text>
                              <ActionButton
                                label={t("settings.monitorUnignore")}
                                size="sm"
                                onPress={() => void unignoreTrafficAlertKey(item())}
                              />
                            </View>
                          </View>
                        )}
                      </Each>
                    </View>
                  </View>
                </If>
              </View>

              <Divider />

              {/* Group D: Logs & Local Controller */}
              <View class="gap-3">
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs font-semibold text-muted-foreground">
                    {t("settings.advancedLogCtrlSection")}
                  </Text>
                  <StatusPill
                    label={
                      coreStatus().coreVersion
                        ? `mihomo v${(coreStatus().coreVersion ?? "").replace(/^v/, "")}`
                        : formatVpnStatus(coreStatus().vpnStatus)
                    }
                    tone={coreStatus().controllerReachable ? "success" : "neutral"}
                  />
                </View>

                <View>
                  <SelectRow<LogLevelChoice>
                    title={t("settings.logLevelLabel")}
                    description={t("settings.logLevelDesc")}
                    options={[
                      { value: "debug", label: "Debug" },
                      { value: "info", label: "Info" },
                      { value: "warning", label: "Warning" },
                      { value: "error", label: "Error" },
                      { value: "silent", label: "Silent" },
                    ]}
                    value={() => (appSettings().logLevel as LogLevelChoice) || "info"}
                    onChange={(v) => void updateAppSettings({ logLevel: v })}
                    widthClass="w-36"
                  />
                  <Divider />
                  <SelectRow<"500" | "1000" | "2000">
                    title={t("settings.logMaxEntriesLabel")}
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
                    widthClass="w-36"
                  />
                  <Divider />
                  <SelectRow<"2" | "4" | "10">
                    title={t("settings.logMaxDiskLabel")}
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
                    widthClass="w-36"
                  />
                </View>

                <View class="flex-row flex-wrap gap-3">
                  <TextField
                    label={t("settings.ctrlPort")}
                    value={ctrl.ctrlPortText()}
                    onChange={(v) => ctrl.ctrlPortText.set(v)}
                    placeholder="9090"
                    class="w-36"
                  />
                  <TextField
                    label={t("settings.ctrlSecret")}
                    value={ctrl.ctrlSecretText()}
                    onChange={(v) => ctrl.ctrlSecretText.set(v)}
                    placeholder={t("settings.ctrlSecretPlaceholder")}
                    masked
                    class="flex-1 min-w-[200px]"
                  />
                </View>

                <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-0.5">
                  <Text class="text-xs font-medium text-foreground">
                    {t("settings.sharedDir")}
                  </Text>
                  <Text class="text-[11px] text-muted-foreground">
                    {coreStatus().dataDir || "group.io.augite.stranger"}
                  </Text>
                </View>
              </View>
            </View>
          </If>
        </Card>
      </Scroll>

      <DnsOverrideModal ctrl={ctrl} layout="desktop" />
      <LanSyncModal ctrl={ctrl} layout="desktop" />
    </View>
  );
}