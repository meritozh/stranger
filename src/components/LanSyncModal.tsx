import { Clipboard, Image, Scroll, Text, View } from "nsh";
import { t } from "nsh/i18n";
import type { createSettingsController } from "../features/settings";
import { showToast } from "../store/appStore";
import {
  ActionButton,
  Divider,
  ModalDialog,
  SectionHeader,
  StatusPill,
  TextField,
  ToggleRow,
} from "../ui";

type SettingsController = ReturnType<typeof createSettingsController>;

export function LanSyncModal(props: {
  ctrl: SettingsController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";

  return (
    <ModalDialog
      open={props.ctrl.showLanSyncModal()}
      onClose={() => void props.ctrl.closeLanSyncModal()}
      maxWidthClass="max-w-lg"
      accessibilityLabel={
        isDesktop() ? t("settings.lanSyncModalTitle") : t("settings.lanSyncPullModalTitle")
      }
    >
      <If
        when={isDesktop()}
        else={
          <View class="gap-3">
            <SectionHeader
              title={t("settings.lanSyncPullModalTitle")}
              subtitle={t("settings.lanSyncPullModalSub")}
            />
            <Scroll
              class="max-h-[360px]"
              keyboardDismissMode="on-drag"
              contentClass="gap-3 pb-[env(keyboard-inset-height)]"
            >
              <ActionButton
                fullWidth
                label={t("settings.lanSyncScanBtn")}
                variant="primary"
                busy={props.ctrl.syncBusy()}
                onPress={() => void props.ctrl.handleScanLanSyncQr()}
              />
              <Divider />
              <TextField
                label={t("settings.lanSyncUrlInputLabel")}
                value={props.ctrl.syncUrlInput()}
                onChange={(v) => props.ctrl.syncUrlInput.set(v)}
                placeholder={t("settings.lanSyncUrlPlaceholder")}
                keyboardType="url"
                returnKeyType="done"
                onSubmit={() => void props.ctrl.handlePullLanSyncUrl()}
              />
            </Scroll>
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => void props.ctrl.closeLanSyncModal()}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("settings.lanSyncPullConfirm")}
                  variant="primary"
                  busy={props.ctrl.syncBusy()}
                  disabled={!props.ctrl.syncUrlInput().trim()}
                  onPress={() => void props.ctrl.handlePullLanSyncUrl()}
                />
              </View>
            </View>
          </View>
        }
      >
        <View class="gap-3">
          <SectionHeader
            title={t("settings.lanSyncModalTitle")}
            subtitle={t("settings.lanSyncModalSub")}
          />

          <View class="rounded-(--radius) border border-border bg-surface-elevated px-3 py-1">
            <ToggleRow
              title={t("settings.lanSyncIncludeProfiles")}
              checked={props.ctrl.syncIncludeProfiles()}
              onChange={(v) => {
                props.ctrl.syncIncludeProfiles.set(v);
                void props.ctrl.startOrRefreshLanSync();
              }}
            />
            <Divider />
            <ToggleRow
              title={t("settings.lanSyncIncludeOverrides")}
              checked={props.ctrl.syncIncludeOverrides()}
              onChange={(v) => {
                props.ctrl.syncIncludeOverrides.set(v);
                void props.ctrl.startOrRefreshLanSync();
              }}
            />
            <Divider />
            <ToggleRow
              title={t("settings.lanSyncIncludeSettings")}
              checked={props.ctrl.syncIncludeSettings()}
              onChange={(v) => {
                props.ctrl.syncIncludeSettings.set(v);
                void props.ctrl.startOrRefreshLanSync();
              }}
            />
          </View>

          <If when={props.ctrl.lanSession()}>
            {(sess) => (
              <View class="items-center gap-2.5 py-2">
                <If when={Boolean(sess().qrDataUrl)}>
                  <View class="rounded-(--radius-card) border border-border bg-white p-3">
                    <Image
                      src={sess().qrDataUrl}
                      style={{ width: 200, height: 200 }}
                    />
                  </View>
                </If>
                <StatusPill
                  label={
                    sess().servedCount > 0
                      ? t("settings.lanSyncServed", { count: sess().servedCount })
                      : t("settings.lanSyncWaiting", {
                          ip: sess().lanIp,
                          port: sess().port,
                        })
                  }
                  tone={sess().servedCount > 0 ? "success" : "primary"}
                />
                <Text class="text-[11px] font-mono text-muted-foreground text-center">
                  {sess().url}
                </Text>
              </View>
            )}
          </If>

          <View class="flex-row justify-end gap-2">
            <If when={props.ctrl.lanSession()?.url}>
              <ActionButton
                label={t("settings.lanSyncCopyUrl")}
                size="sm"
                onPress={() => {
                  const u = props.ctrl.lanSession()?.url;
                  if (u) {
                    void Clipboard.writeText(u);
                    showToast(t("settings.lanSyncUrlCopied"), "info");
                  }
                }}
              />
            </If>
            <ActionButton
              label={t("settings.lanSyncStopBtn")}
              variant="danger"
              size="sm"
              onPress={() => void props.ctrl.closeLanSyncModal()}
            />
          </View>
        </View>
      </If>
    </ModalDialog>
  );
}