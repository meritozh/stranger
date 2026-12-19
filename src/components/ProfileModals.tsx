import { Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import type { createProfilesController } from "../features/profiles";
import type { ProfileFetchMode } from "../types";
import {
  ActionButton,
  animateLayout,
  CodeEditor,
  Divider,
  Icon,
  ModalDialog,
  SectionHeader,
  SelectRow,
  TextField,
  ToggleRow,
} from "../ui";

type ProfilesController = ReturnType<typeof createProfilesController>;
type IntervalOpt = "0" | "6" | "12" | "24" | "72" | "168";

function intervalOptions(): Array<{ value: IntervalOpt; label: string }> {
  return [
    { value: "0", label: t("profiles.intervalOff") },
    { value: "6", label: t("profiles.intervalHours", { hours: 6 }) },
    { value: "12", label: t("profiles.intervalHours", { hours: 12 }) },
    { value: "24", label: t("profiles.intervalHours", { hours: 24 }) },
    { value: "72", label: t("profiles.intervalDays", { days: 3 }) },
    { value: "168", label: t("profiles.intervalDays", { days: 7 }) },
  ];
}

function fetchModeOptions(): Array<{ value: ProfileFetchMode; label: string }> {
  return [
    { value: "auto", label: t("profiles.fetchModeAuto") },
    { value: "direct", label: t("profiles.fetchModeDirect") },
    { value: "proxy", label: t("profiles.fetchModeProxy") },
  ];
}

export function ProfileModals(props: {
  ctrl: ProfilesController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";
  const showUrlAdvanced = signal(false);
  const showOptAdvanced = signal(false);

  return (
    <>
      <ModalDialog
        open={props.ctrl.showUrlModal()}
        onClose={() => {
          showUrlAdvanced.set(false);
          props.ctrl.showUrlModal.set(false);
        }}
        maxWidthClass="max-w-xl"
        accessibilityLabel={t("profiles.importModalTitle")}
      >
        <SectionHeader
          title={t("profiles.importModalTitle")}
          subtitle={t("profiles.importModalSub")}
        />
        <Scroll
          class={isDesktop() ? "max-h-[420px]" : "flex-1 min-h-0"}
          keyboardDismissMode="on-drag"
          contentClass={isDesktop() ? "gap-3" : "gap-3 pb-[env(keyboard-inset-height)]"}
        >
          <TextField
            label={t("profiles.subUrlLabel")}
            value={props.ctrl.urlInput()}
            onChange={(v) => props.ctrl.urlInput.set(v)}
            placeholder={t("profiles.subUrlPlaceholder")}
            keyboardType="url"
            returnKeyType="next"
          />
          <TextField
            label={t("profiles.remarkLabel")}
            value={props.ctrl.nameInput()}
            onChange={(v) => props.ctrl.nameInput.set(v)}
            placeholder={t("profiles.remarkPlaceholder")}
          />
          <SelectRow<IntervalOpt>
            stackOnMobile
            title={t("profiles.updateIntervalLabel")}
            options={intervalOptions()}
            value={props.ctrl.urlIntervalHours}
            onChange={(v) => props.ctrl.urlIntervalHours.set(v)}
            widthClass={isDesktop() ? "w-44" : "w-full"}
          />
          <Divider />
          <Button
            onPress={() => {
              animateLayout("ease");
              showUrlAdvanced.update((v) => !v);
            }}
            class="flex-row items-center justify-between py-1.5 rounded-(--radius) hover:bg-accent/50"
          >
            <Text class="text-xs font-medium text-muted-foreground">
              {t("profiles.advancedFetchToggle")}
            </Text>
            <Icon
              name={showUrlAdvanced() ? "chevronDown" : "chevronRight"}
              size={14}
              tone="muted"
            />
          </Button>
          <If when={showUrlAdvanced()}>
            <View class="gap-3 pt-1">
              <SelectRow<ProfileFetchMode>
                stackOnMobile
                title={t("profiles.fetchModeLabel")}
                options={fetchModeOptions()}
                value={props.ctrl.urlFetchMode}
                onChange={(v) => props.ctrl.urlFetchMode.set(v)}
                widthClass={isDesktop() ? "w-56" : "w-full"}
              />
              <TextField
                label={t("profiles.userAgentLabel")}
                value={props.ctrl.urlUserAgent()}
                onChange={(v) => props.ctrl.urlUserAgent.set(v)}
                placeholder={t("profiles.userAgentPlaceholder")}
              />
              <ToggleRow
                title={t("profiles.allowInsecureTitle")}
                description={t("profiles.allowInsecureDesc")}
                checked={props.ctrl.urlAllowInsecure()}
                onChange={(v) => props.ctrl.urlAllowInsecure.set(v)}
              />
            </View>
          </If>
        </Scroll>
        <If
          when={isDesktop()}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => {
                    showUrlAdvanced.set(false);
                    props.ctrl.showUrlModal.set(false);
                  }}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("profiles.importConfirm")}
                  variant="primary"
                  busy={props.ctrl.busy() === "import-url"}
                  onPress={() => void props.ctrl.handleImportUrl()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton
              label={t("common.cancel")}
              onPress={() => {
                showUrlAdvanced.set(false);
                props.ctrl.showUrlModal.set(false);
              }}
            />
            <ActionButton
              label={t("profiles.importConfirm")}
              variant="primary"
              busy={props.ctrl.busy() === "import-url"}
              onPress={() => void props.ctrl.handleImportUrl()}
            />
          </View>
        </If>
      </ModalDialog>

      <ModalDialog
        open={props.ctrl.editingSubId() !== null}
        onClose={() => {
          showOptAdvanced.set(false);
          props.ctrl.editingSubId.set(null);
        }}
        maxWidthClass="max-w-xl"
        accessibilityLabel={t("profiles.subOptionsTitle")}
      >
        <SectionHeader
          title={t("profiles.subOptionsTitle")}
          subtitle={t("profiles.subOptionsSub")}
        />
        <Scroll
          class={isDesktop() ? "max-h-[420px]" : "flex-1 min-h-0"}
          keyboardDismissMode="on-drag"
          contentClass={isDesktop() ? "gap-3" : "gap-3 pb-[env(keyboard-inset-height)]"}
        >
          <TextField
            label={t("profiles.remarkLabel")}
            value={props.ctrl.optName()}
            onChange={(v) => props.ctrl.optName.set(v)}
            placeholder={t("profiles.remarkPlaceholder")}
          />
          <TextField
            label={t("profiles.subUrlLabel")}
            value={props.ctrl.optUrl()}
            onChange={(v) => props.ctrl.optUrl.set(v)}
            placeholder={t("profiles.subUrlPlaceholder")}
            keyboardType="url"
          />
          <SelectRow<IntervalOpt>
            stackOnMobile
            title={t("profiles.updateIntervalLabel")}
            options={intervalOptions()}
            value={props.ctrl.optIntervalHours}
            onChange={(v) => props.ctrl.optIntervalHours.set(v)}
            widthClass={isDesktop() ? "w-44" : "w-full"}
          />
          <Divider />
          <Button
            onPress={() => {
              animateLayout("ease");
              showOptAdvanced.update((v) => !v);
            }}
            class="flex-row items-center justify-between py-1.5 rounded-(--radius) hover:bg-accent/50"
          >
            <Text class="text-xs font-medium text-muted-foreground">
              {t("profiles.advancedFetchToggle")}
            </Text>
            <Icon
              name={showOptAdvanced() ? "chevronDown" : "chevronRight"}
              size={14}
              tone="muted"
            />
          </Button>
          <If when={showOptAdvanced()}>
            <View class="gap-3 pt-1">
              <SelectRow<ProfileFetchMode>
                stackOnMobile
                title={t("profiles.fetchModeLabel")}
                options={fetchModeOptions()}
                value={props.ctrl.optFetchMode}
                onChange={(v) => props.ctrl.optFetchMode.set(v)}
                widthClass={isDesktop() ? "w-56" : "w-full"}
              />
              <TextField
                label={t("profiles.userAgentLabel")}
                value={props.ctrl.optUserAgent()}
                onChange={(v) => props.ctrl.optUserAgent.set(v)}
                placeholder={t("profiles.userAgentPlaceholder")}
              />
              <ToggleRow
                title={t("profiles.allowInsecureTitle")}
                description={t("profiles.allowInsecureDesc")}
                checked={props.ctrl.optAllowInsecure()}
                onChange={(v) => props.ctrl.optAllowInsecure.set(v)}
              />
            </View>
          </If>
        </Scroll>
        <If
          when={isDesktop()}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => {
                    showOptAdvanced.set(false);
                    props.ctrl.editingSubId.set(null);
                  }}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.save")}
                  variant="primary"
                  busy={props.ctrl.busy() === "sub-options"}
                  onPress={() => void props.ctrl.handleSaveSubOptions()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton
              label={t("common.cancel")}
              onPress={() => {
                showOptAdvanced.set(false);
                props.ctrl.editingSubId.set(null);
              }}
            />
            <ActionButton
              label={t("common.save")}
              variant="primary"
              busy={props.ctrl.busy() === "sub-options"}
              onPress={() => void props.ctrl.handleSaveSubOptions()}
            />
          </View>
        </If>
      </ModalDialog>

      <ModalDialog
        open={props.ctrl.showCreateModal() !== null}
        onClose={() => props.ctrl.showCreateModal.set(null)}
        maxWidthClass="max-w-2xl"
        accessibilityLabel={
          props.ctrl.showCreateModal() === "override"
            ? t("profiles.createOverrideTitle")
            : t("profiles.createProfileTitle")
        }
      >
        <SectionHeader
          title={
            props.ctrl.showCreateModal() === "override"
              ? t("profiles.createOverrideTitle")
              : t("profiles.createProfileTitle")
          }
          subtitle={
            props.ctrl.showCreateModal() === "override"
              ? t("profiles.createOverrideSub")
              : undefined
          }
        />
        <If
          when={isDesktop()}
          else={
            <Scroll
              class="flex-1 min-h-0"
              keyboardDismissMode="on-drag"
              contentClass="gap-3 pb-[env(keyboard-inset-height)]"
            >
              <TextField
                label={t("profiles.nameLabel")}
                value={props.ctrl.createName()}
                onChange={(v) => props.ctrl.createName.set(v)}
                placeholder={t("profiles.namePlaceholder")}
              />
              <If when={props.ctrl.showCreateModal() === "override"}>
                <TextField
                  label={t("profiles.descLabel")}
                  value={props.ctrl.createDesc()}
                  onChange={(v) => props.ctrl.createDesc.set(v)}
                  placeholder={t("profiles.descPlaceholder")}
                />
              </If>
              <CodeEditor
                value={props.ctrl.createYaml()}
                onChange={(v) => props.ctrl.createYaml.set(v)}
                language="yaml"
                class="h-56"
              />
            </Scroll>
          }
        >
          <View class="gap-3">
            <TextField
              label={t("profiles.nameLabel")}
              value={props.ctrl.createName()}
              onChange={(v) => props.ctrl.createName.set(v)}
              placeholder={t("profiles.namePlaceholder")}
            />
            <If when={props.ctrl.showCreateModal() === "override"}>
              <TextField
                label={t("profiles.descLabel")}
                value={props.ctrl.createDesc()}
                onChange={(v) => props.ctrl.createDesc.set(v)}
                placeholder={t("profiles.descPlaceholder")}
              />
            </If>
            <CodeEditor
              value={props.ctrl.createYaml()}
              onChange={(v) => props.ctrl.createYaml.set(v)}
              language="yaml"
              class="h-64"
            />
          </View>
        </If>
        <If
          when={isDesktop()}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => props.ctrl.showCreateModal.set(null)}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.save")}
                  variant="primary"
                  busy={props.ctrl.busy() === "create"}
                  onPress={() => void props.ctrl.handleCreateSubmit()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton
              label={t("common.cancel")}
              onPress={() => props.ctrl.showCreateModal.set(null)}
            />
            <ActionButton
              label={t("common.save")}
              variant="primary"
              busy={props.ctrl.busy() === "create"}
              onPress={() => void props.ctrl.handleCreateSubmit()}
            />
          </View>
        </If>
      </ModalDialog>
    </>
  );
}