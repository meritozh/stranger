import { keyboardFrame, safeAreaInsets, Scroll, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { formatVpnStatus } from "../../api/native";
import { DnsOverrideModal } from "../../components/DnsOverrideModal";
import { createSettingsController } from "../../features/settings";
import {
  appSettings,
  coreStatus,
  isIOS,
  RECOMMENDED_DNS,
  refreshStatusAndSettings,
  updateAppSettings,
} from "../../store/appStore";
import type {
  ControllerMode,
  LanguageChoice,
  LogLevelChoice,
  ThemeChoice,
} from "../../types";
import {
  ActionButton,
  Card,
  Divider,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SectionHeader,
  SelectRow,
  StatusPill,
  TextField,
  ToggleRow,
  ToggleSwitch,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

export function SettingsPage() {
  const insets = safeAreaInsets();
  const ctrl = createSettingsController();

  return (
    <NavPage
      title={t("nav.settings")}
      headerLargeTitle={false}
      popOnSwipe
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
        <Scroll
          class="flex-1"
          keyboardDismissMode="on-drag"
          contentClass="px-4 pt-2 gap-4"
          contentStyle={{
            paddingBottom: Math.max(
              mobileScrollBottomPadding(insets().bottom),
              keyboardFrame().height + 16,
            ),
          }}
          scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
        >
          <Card class="gap-1">
            <SectionHeader title={t("settings.appearanceTitle")} />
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
            </View>
          </Card>

          <Card class="gap-3">
            <SectionHeader
              title={t("settings.networkTitle")}
              subtitle={t("settings.networkSub")}
            />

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
              <View class="gap-2.5 py-3">
                <View class="flex-row items-center justify-between gap-4">
                  <View class="flex-1 gap-0.5">
                    <Text class="text-[15px] font-medium text-foreground">
                      {t("settings.dnsOverrideTitle")}
                    </Text>
                    <Text class="text-[13px] text-muted-foreground">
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
                  <ToggleSwitch
                    checked={Boolean(appSettings().dnsOverrideEnabled)}
                    accessibilityLabel={t("settings.dnsOverrideTitle")}
                    onChange={(v) => void updateAppSettings({ dnsOverrideEnabled: v })}
                  />
                </View>
                <View class="flex-row">
                  <ActionButton
                    label={t("settings.dnsConfigure")}
                    icon="settings"
                    size="sm"
                    onPress={ctrl.openDnsModal}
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

            <Divider />

            <View class="gap-3">
              <TextField
                label={t("settings.mixedPort")}
                value={ctrl.mixedPortText()}
                onChange={(v) => ctrl.mixedPortText.set(v)}
                placeholder="7890"
                keyboardType="number-pad"
                class="w-full"
              />
              <TextField
                label={t("settings.testUrl")}
                value={ctrl.testUrlText()}
                onChange={(v) => ctrl.testUrlText.set(v)}
                placeholder="https://www.gstatic.com/generate_204"
                keyboardType="url"
                class="w-full"
              />
              <If when={!isIOS}>
                <TextField
                  label={t("settings.coreRepo")}
                  value={ctrl.coreRepoText()}
                  onChange={(v) => ctrl.coreRepoText.set(v)}
                  placeholder="meritozh/stranger-core"
                  class="w-full"
                />
              </If>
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
                onPress={ctrl.saveNetworkFields}
              />
            </View>
          </Card>

          <Card class="gap-1">
            <SectionHeader
              title={t("settings.logRetentionTitle")}
              subtitle={t("settings.logRetentionSub")}
            />
            <View class="pt-1">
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
          </Card>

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

            <SelectRow<ControllerMode>
              stackOnMobile
              title={t("settings.runMode")}
              options={[
                { value: "local", label: t("settings.modeLocal") },
                { value: "remote", label: t("settings.modeRemote") },
              ]}
              value={() => appSettings().controllerMode}
              onChange={(m) => void updateAppSettings({ controllerMode: m })}
              widthClass="w-full"
            />

            <View class="gap-3">
              <View class="flex-row gap-2.5">
                <TextField
                  label={t("settings.ctrlHost")}
                  value={ctrl.ctrlHostText()}
                  onChange={(v) => ctrl.ctrlHostText.set(v)}
                  placeholder="127.0.0.1"
                  keyboardType="url"
                  class="flex-1 min-w-0"
                />
                <TextField
                  label={t("settings.ctrlPort")}
                  value={ctrl.ctrlPortText()}
                  onChange={(v) => ctrl.ctrlPortText.set(v)}
                  placeholder="9090"
                  keyboardType="number-pad"
                  class="w-28"
                />
              </View>
              <TextField
                label={t("settings.ctrlSecret")}
                value={ctrl.ctrlSecretText()}
                onChange={(v) => ctrl.ctrlSecretText.set(v)}
                placeholder={t("settings.ctrlSecretPlaceholder")}
                masked
                class="w-full"
              />
              <View class="flex-row justify-end">
                <ActionButton
                  label={t("settings.saveController")}
                  variant="primary"
                  size="sm"
                  onPress={ctrl.saveNetworkFields}
                />
              </View>
            </View>

            <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-0.5">
              <Text class="text-xs font-medium text-foreground">
                {isIOS ? t("settings.appGroupId") : t("settings.sharedDir")}
              </Text>
              <Text class="text-[11px] text-muted-foreground">
                {isIOS
                  ? "group.io.augite.stranger"
                  : coreStatus().dataDir || "group.io.augite.stranger"}
              </Text>
            </View>
          </Card>

          <Card class="gap-1">
            <Text class="text-xs font-semibold text-foreground">
              {t("settings.aboutTitle")}
            </Text>
            <Text class="text-[11px] text-muted-foreground">
              {t("settings.aboutDesc", { repo: appSettings().coreRepo })}
            </Text>
          </Card>
        </Scroll>

        <DnsOverrideModal ctrl={ctrl} layout="mobile" />
      </View>
    </NavPage>
  );
}
