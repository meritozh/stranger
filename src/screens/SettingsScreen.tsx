import { effect, Scroll, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatVpnStatus } from "../api/native";
import {
  appSettings,
  coreStatus,
  refreshStatusAndSettings,
  updateAppSettings,
} from "../store/appStore";
import type { ControllerMode, LanguageChoice, ThemeChoice, TunStack } from "../types";
import {
  ActionButton,
  Card,
  Divider,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
  ToggleRow,
} from "../ui";

export function SettingsScreen() {
  const mixedPortText = signal(String(appSettings().mixedPort));
  const ctrlHostText = signal(appSettings().controllerHost);
  const ctrlPortText = signal(String(appSettings().controllerPort));
  const ctrlSecretText = signal(appSettings().controllerSecret);
  const testUrlText = signal(appSettings().latencyTestUrl);
  const coreRepoText = signal(appSettings().coreRepo);

  effect(() => {
    const s = appSettings();
    mixedPortText.set(String(s.mixedPort));
    ctrlHostText.set(s.controllerHost);
    ctrlPortText.set(String(s.controllerPort));
    ctrlSecretText.set(s.controllerSecret);
    testUrlText.set(s.latencyTestUrl);
    coreRepoText.set(s.coreRepo);
  });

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

      {/* TUN & Proxy Network Options */}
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
          <ToggleRow
            title={t("settings.ipv6Title")}
            description={t("settings.ipv6Desc")}
            checked={appSettings().ipv6}
            onChange={(v) => void updateAppSettings({ ipv6: v })}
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
  );
}