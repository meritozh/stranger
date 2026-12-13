import { platform, Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import type { createCustomGroupsController } from "../features/customGroups";
import type { CustomGroupMemberMode, CustomGroupType } from "../types";
import {
  ActionButton,
  animateLayout,
  Divider,
  Icon,
  ModalDialog,
  SectionHeader,
  SelectField,
  TextField,
} from "../ui";

type CustomGroupsController = ReturnType<typeof createCustomGroupsController>;

export function CustomGroupModal(props: {
  ctrl: CustomGroupsController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";

  const typeOptions = (): Array<{ value: CustomGroupType; label: string }> => [
    { value: "select", label: t("customGroups.typeSelect") },
    { value: "url-test", label: t("customGroups.typeUrlTest") },
    { value: "fallback", label: t("customGroups.typeFallback") },
    { value: "load-balance", label: t("customGroups.typeLoadBalance") },
  ];

  const memberModeOptions = (): Array<{ value: CustomGroupMemberMode; label: string }> => [
    { value: "include_all_proxies", label: t("customGroups.modeIncludeAllProxies") },
    { value: "include_all", label: t("customGroups.modeIncludeAll") },
    { value: "providers", label: t("customGroups.modeProviders") },
    { value: "manual", label: t("customGroups.modeManual") },
  ];

  const formContent = (
    <View class="gap-4">
      <TextField
        label={t("customGroups.nameLabel")}
        value={props.ctrl.name()}
        onChange={(v) => props.ctrl.name.set(v)}
        placeholder={t("customGroups.namePlaceholder")}
      />

      <View class={isDesktop() ? "flex-row gap-3" : "gap-2.5"}>
        <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
          <SelectField<CustomGroupType>
            label={t("customGroups.typeLabel")}
            options={typeOptions()}
            value={props.ctrl.groupType}
            onChange={(v) => {
              animateLayout("ease");
              props.ctrl.groupType.set(v);
            }}
          />
        </View>
        <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
          <SelectField<CustomGroupMemberMode>
            label={t("customGroups.memberModeLabel")}
            options={memberModeOptions()}
            value={props.ctrl.memberMode}
            onChange={(v) => {
              animateLayout("ease");
              props.ctrl.memberMode.set(v);
            }}
          />
        </View>
      </View>

      <If when={props.ctrl.memberMode() !== "manual"}>
        <View class="gap-2.5">
          <View class={isDesktop() ? "flex-row gap-3" : "gap-2.5"}>
            <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
              <TextField
                label={t("customGroups.filterLabel")}
                value={props.ctrl.filter()}
                onChange={(v) => props.ctrl.filter.set(v)}
                placeholder="(?i)香港|HK"
              />
            </View>
            <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
              <TextField
                label={t("customGroups.excludeFilterLabel")}
                value={props.ctrl.excludeFilter()}
                onChange={(v) => props.ctrl.excludeFilter.set(v)}
                placeholder="(?i)倍率|官网"
              />
            </View>
          </View>
          <Text class="text-[11px] text-muted-foreground">
            {t("customGroups.filterHint")}
          </Text>
        </View>
      </If>

      <If when={props.ctrl.memberMode() === "providers"}>
        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">
            {t("customGroups.providersLabel")}
          </Text>
          <If when={props.ctrl.availableProviders().length > 0}>
            <View class="flex-row flex-wrap gap-1.5">
              <Each of={props.ctrl.availableProviders()} key={(p) => p}>
                {(prov) => (
                  <GroupChip
                    label={prov()}
                    selected={props.ctrl.useProviders().includes(prov())}
                    desktop={isDesktop()}
                    onPress={() => props.ctrl.toggleUseProvider(prov())}
                  />
                )}
              </Each>
            </View>
          </If>
          <View class="flex-row items-center gap-2">
            <TextField
              value={props.ctrl.providerInput()}
              onChange={(v) => props.ctrl.providerInput.set(v)}
              onSubmit={props.ctrl.addManualProvider}
              placeholder={t("customGroups.providersPlaceholder")}
              class="flex-1 min-w-0"
            />
            <ActionButton
              label={t("customGroups.addBtn")}
              size="sm"
              onPress={props.ctrl.addManualProvider}
            />
          </View>
        </View>
      </If>

      <Divider />

      {/* Explicit proxies: members (required in manual mode, optional extra sub-groups/DIRECT in dynamic modes) */}
      <View class="gap-2.5">
        <View class="gap-0.5">
          <Text class="text-xs font-semibold text-foreground">
            {props.ctrl.memberMode() === "manual"
              ? t("customGroups.proxiesRequiredTitle")
              : t("customGroups.proxiesExtraTitle")}
          </Text>
          <Text class="text-[11px] text-muted-foreground">
            {t("customGroups.proxiesHint")}
          </Text>
        </View>

        <If when={props.ctrl.proxiesList().length > 0}>
          <View class="flex-row flex-wrap gap-1.5">
            <Each of={props.ctrl.proxiesList()} key={(m) => m}>
              {(member) => (
                <Button
                  accessibilityLabel={`${member()} · ${t("common.delete")}`}
                  onPress={() => props.ctrl.removeMemberProxy(member())}
                  class={`flex-row items-center gap-1.5 max-w-[240px] ${
                    isDesktop()
                      ? "rounded-lg px-2.5 py-1"
                      : "min-h-[34px] rounded-(--radius) px-3 py-1"
                  } bg-primary border border-primary`}
                >
                  <Text class="text-xs font-semibold text-primary-foreground line-clamp-1">
                    {member()}
                  </Text>
                  <Icon name="x" size={11} tone="primaryForeground" />
                </Button>
              )}
            </Each>
          </View>
        </If>

        <View class="flex-row items-center gap-2">
          <TextField
            value={props.ctrl.manualProxyInput()}
            onChange={(v) => props.ctrl.manualProxyInput.set(v)}
            onSubmit={props.ctrl.addManualProxy}
            placeholder={t("customGroups.manualProxyPlaceholder")}
            class="flex-1 min-w-0"
          />
          <ActionButton
            label={t("customGroups.addBtn")}
            size="sm"
            onPress={props.ctrl.addManualProxy}
          />
        </View>

        <View class="gap-2 rounded-(--radius) border border-border bg-card/70 p-2.5">
          <View class="gap-1">
            <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
              {t("customRules.targetBuiltin")}
            </Text>
            <View class="flex-row flex-wrap gap-1.5">
              <GroupChip
                label="DIRECT"
                selected={props.ctrl.proxiesList().includes("DIRECT")}
                desktop={isDesktop()}
                onPress={() => props.ctrl.toggleMemberProxy("DIRECT")}
              />
              <GroupChip
                label="REJECT"
                selected={props.ctrl.proxiesList().includes("REJECT")}
                desktop={isDesktop()}
                onPress={() => props.ctrl.toggleMemberProxy("REJECT")}
              />
            </View>
          </View>

          <If when={props.ctrl.availableGroups().length > 0}>
            <View class="gap-1">
              <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
                {t("customRules.targetGroups")}
              </Text>
              <View class="flex-row flex-wrap gap-1.5">
                <Each of={props.ctrl.availableGroups()} key={(g) => g}>
                  {(g) => (
                    <GroupChip
                      label={g()}
                      selected={props.ctrl.proxiesList().includes(g())}
                      desktop={isDesktop()}
                      onPress={() => props.ctrl.toggleMemberProxy(g())}
                    />
                  )}
                </Each>
              </View>
            </View>
          </If>

          <TextField
            search
            returnKeyType="search"
            value={props.ctrl.nodeSearch()}
            onChange={(v) => props.ctrl.nodeSearch.set(v)}
            placeholder={t("customGroups.searchNodesPlaceholder")}
          />

          <If when={props.ctrl.availableNodes().length > 0}>
            <View class="flex-row flex-wrap gap-1.5">
              <Each of={props.ctrl.availableNodes()} key={(n) => n}>
                {(n) => (
                  <GroupChip
                    label={n()}
                    selected={props.ctrl.proxiesList().includes(n())}
                    desktop={isDesktop()}
                    onPress={() => props.ctrl.toggleMemberProxy(n())}
                  />
                )}
              </Each>
            </View>
          </If>
        </View>
      </View>

      <If when={props.ctrl.groupType() !== "select"}>
        <Divider />
        <View class="gap-2.5">
          <Text class="text-xs font-semibold text-foreground">
            {t("customGroups.probeSectionTitle")}
          </Text>
          <TextField
            label={t("customGroups.testUrlLabel")}
            value={props.ctrl.testUrl()}
            onChange={(v) => props.ctrl.testUrl.set(v)}
            placeholder="https://www.gstatic.com/generate_204"
            keyboardType="url"
          />
          <View class={isDesktop() ? "flex-row gap-3" : "gap-2.5"}>
            <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
              <TextField
                label={t("customGroups.intervalLabel")}
                value={props.ctrl.intervalText()}
                onChange={(v) => props.ctrl.intervalText.set(v)}
                placeholder="300"
              />
            </View>
            <If when={props.ctrl.groupType() === "url-test"}>
              <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
                <TextField
                  label={t("customGroups.toleranceLabel")}
                  value={props.ctrl.toleranceText()}
                  onChange={(v) => props.ctrl.toleranceText.set(v)}
                  placeholder="50"
                />
              </View>
            </If>
          </View>
        </View>
      </If>
    </View>
  );

  return (
    <ModalDialog
      open={props.ctrl.showModal()}
      onClose={() => props.ctrl.showModal.set(false)}
      maxWidthClass="max-w-2xl"
      accessibilityLabel={
        props.ctrl.editingId()
          ? t("customGroups.modalEditTitle")
          : t("customGroups.modalCreateTitle")
      }
    >
      <SectionHeader
        title={
          props.ctrl.editingId()
            ? t("customGroups.modalEditTitle")
            : t("customGroups.modalCreateTitle")
        }
        subtitle={t("customGroups.modalSub")}
      />

      <Scroll
        class={isDesktop() ? "" : "flex-1 min-h-0"}
        keyboardDismissMode="on-drag"
        style={isDesktop() ? { maxHeight: platform.desktop ? 480 : undefined } : undefined}
        contentClass="gap-3.5 pb-[env(keyboard-inset-height)]"
      >
        {formContent}
      </Scroll>

      <If
        when={isDesktop()}
        else={
          <View class="flex-row items-center gap-2 pt-1">
            <View class="flex-1">
              <ActionButton
                fullWidth
                label={t("common.cancel")}
                onPress={() => props.ctrl.showModal.set(false)}
              />
            </View>
            <View class="flex-1">
              <ActionButton
                fullWidth
                label={t("customGroups.saveGroup")}
                variant="primary"
                busy={props.ctrl.saving()}
                onPress={() => void props.ctrl.handleSave()}
              />
            </View>
          </View>
        }
      >
        <View class="flex-row justify-end gap-2 pt-1">
          <ActionButton
            label={t("common.cancel")}
            onPress={() => props.ctrl.showModal.set(false)}
          />
          <ActionButton
            label={t("customGroups.saveGroup")}
            variant="primary"
            busy={props.ctrl.saving()}
            onPress={() => void props.ctrl.handleSave()}
          />
        </View>
      </If>
    </ModalDialog>
  );
}

function GroupChip(props: {
  label: string;
  selected: boolean;
  desktop: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      selected={props.selected}
      onPress={props.onPress}
      class={`max-w-[240px] ${
        props.desktop
          ? "rounded-lg px-2.5 py-1"
          : "min-h-[36px] justify-center rounded-(--radius) px-3 py-1.5"
      } border transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring ${
        props.selected
          ? "bg-primary border-primary"
          : "bg-surface-elevated border-border hover:bg-accent"
      }`}
    >
      <Text
        class={`text-xs line-clamp-1 ${
          props.selected ? "font-semibold text-primary-foreground" : "text-foreground"
        }`}
      >
        {props.label}
      </Text>
    </Button>
  );
}
