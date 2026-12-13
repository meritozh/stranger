import { platform, Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import type { createCustomProvidersController } from "../features/customProviders";
import type { CustomProviderSourceKind } from "../types";
import {
  ActionButton,
  animateLayout,
  Divider,
  ModalDialog,
  SectionHeader,
  SegmentedControl,
  SelectField,
  TextField,
} from "../ui";

type CustomProvidersController = ReturnType<typeof createCustomProvidersController>;

export function CustomProviderModal(props: {
  ctrl: CustomProvidersController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";

  const sourceOptions = (): Array<{ value: CustomProviderSourceKind; label: string }> => [
    { value: "http", label: t("customProviders.sourceHttp") },
    { value: "profile", label: t("customProviders.sourceProfile") },
    { value: "custom_nodes", label: t("customProviders.sourceCustomNodes") },
  ];

  const profileOptions = () =>
    props.ctrl.profiles().map((p) => ({
      value: p.id,
      label: p.name,
    }));

  const formContent = (
    <View class="gap-4">
      <TextField
        label={t("customProviders.nameLabel")}
        value={props.ctrl.nameText()}
        onChange={(v) => props.ctrl.nameText.set(v)}
        placeholder={t("customProviders.namePlaceholder")}
      />

      <View class="gap-1.5">
        <Text class="text-xs font-medium text-foreground">
          {t("customProviders.sourceKindLabel")}
        </Text>
        <SegmentedControl<CustomProviderSourceKind>
          options={sourceOptions()}
          value={props.ctrl.sourceKind}
          onChange={(v) => {
            animateLayout("ease");
            props.ctrl.sourceKind.set(v);
          }}
          fullWidth
        />
      </View>

      <If when={props.ctrl.sourceKind() === "http"}>
        <View class="gap-2.5">
          <View class="flex-row items-end gap-2">
            <TextField
              label={t("customProviders.urlLabel")}
              value={props.ctrl.urlText()}
              onChange={(v) => props.ctrl.urlText.set(v)}
              placeholder="https://example.com/sub"
              masked={!props.ctrl.showUrlSecret()}
              class="flex-1 min-w-0"
            />
            <ActionButton
              label={
                props.ctrl.showUrlSecret()
                  ? t("customProviders.hideUrl")
                  : t("customProviders.showUrl")
              }
              size="sm"
              onPress={() => props.ctrl.showUrlSecret.set(!props.ctrl.showUrlSecret())}
            />
          </View>
          <Text class="text-[11px] text-muted-foreground">
            {t("customProviders.urlHint")}
          </Text>

          <View class={isDesktop() ? "flex-row gap-3" : "gap-2.5"}>
            <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
              <TextField
                label={t("customProviders.intervalLabel")}
                value={props.ctrl.intervalText()}
                onChange={(v) => props.ctrl.intervalText.set(v)}
                placeholder="43200"
                keyboardType="number-pad"
              />
            </View>
            <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
              <TextField
                label={t("customProviders.proxyLabel")}
                value={props.ctrl.proxyText()}
                onChange={(v) => props.ctrl.proxyText.set(v)}
                placeholder="DIRECT"
              />
            </View>
          </View>
        </View>
      </If>

      <If when={props.ctrl.sourceKind() === "profile"}>
        <If
          when={profileOptions().length > 0}
          else={
            <Text class="text-xs text-muted-foreground">
              {t("customProviders.noProfilesAvailable")}
            </Text>
          }
        >
          <SelectField<string>
            label={t("customProviders.profileLabel")}
            options={profileOptions()}
            value={() => props.ctrl.profileId() ?? ""}
            onChange={(v) => props.ctrl.profileId.set(v || null)}
          />
        </If>
      </If>

      <If when={props.ctrl.sourceKind() === "custom_nodes"}>
        <View class="gap-1.5">
          <Text class="text-xs font-medium text-foreground">
            {t("customProviders.customNodesLabel")}
          </Text>
          <If
            when={props.ctrl.customNodes().length > 0}
            else={
              <Text class="text-xs text-muted-foreground">
                {t("customProviders.noCustomNodesAvailable")}
              </Text>
            }
          >
            <View class="flex-row flex-wrap gap-1.5 rounded-(--radius) border border-border bg-card/70 p-2.5">
              <Each of={props.ctrl.customNodes()} key={(n) => n.id}>
                {(n) => (
                  <SelectableChip
                    label={n().name}
                    selected={props.ctrl.customNodeIds().includes(n().id)}
                    desktop={isDesktop()}
                    onPress={() => props.ctrl.toggleCustomNode(n().id)}
                  />
                )}
              </Each>
            </View>
          </If>
          <Text class="text-[11px] text-muted-foreground">
            {t("customProviders.customNodesHint")}
          </Text>
        </View>
      </If>

      <Divider />

      <View class="gap-2.5">
        <Text class="text-xs font-semibold text-foreground">
          {t("customProviders.overrideTitle")}
        </Text>

        <TextField
          label={t("customProviders.dialerProxyLabel")}
          value={props.ctrl.dialerProxyText()}
          onChange={(v) => props.ctrl.dialerProxyText.set(v)}
          placeholder={t("customProviders.dialerProxyPlaceholder")}
        />

        <If when={props.ctrl.availableDialerGroups().length > 0}>
          <View class="gap-1.5">
            <Text class="text-[11px] text-muted-foreground">
              {t("customProviders.dialerProxyChipsHint")}
            </Text>
            <View class="flex-row flex-wrap gap-1.5">
              <Each of={props.ctrl.availableDialerGroups()} key={(g) => g}>
                {(g) => (
                  <SelectableChip
                    label={g()}
                    selected={props.ctrl.dialerProxyText().trim() === g()}
                    desktop={isDesktop()}
                    onPress={() =>
                      props.ctrl.dialerProxyText.set(
                        props.ctrl.dialerProxyText().trim() === g() ? "" : g(),
                      )
                    }
                  />
                )}
              </Each>
            </View>
          </View>
        </If>

        <TextField
          label={t("customProviders.prefixLabel")}
          value={props.ctrl.additionalPrefixText()}
          onChange={(v) => props.ctrl.additionalPrefixText.set(v)}
          placeholder={t("customProviders.prefixPlaceholder")}
        />
      </View>
    </View>
  );

  return (
    <ModalDialog
      open={props.ctrl.modalOpen()}
      onClose={props.ctrl.closeModal}
      maxWidthClass="max-w-[540px]"
      accessibilityLabel={
        props.ctrl.editingId()
          ? t("customProviders.modalEditTitle")
          : t("customProviders.modalCreateTitle")
      }
    >
      <SectionHeader
        title={
          props.ctrl.editingId()
            ? t("customProviders.modalEditTitle")
            : t("customProviders.modalCreateTitle")
        }
        subtitle={t("customProviders.modalSub")}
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
                onPress={props.ctrl.closeModal}
              />
            </View>
            <View class="flex-1">
              <ActionButton
                fullWidth
                label={t("customProviders.saveBtn")}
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
            onPress={props.ctrl.closeModal}
          />
          <ActionButton
            label={t("customProviders.saveBtn")}
            variant="primary"
            busy={props.ctrl.saving()}
            onPress={() => void props.ctrl.handleSave()}
          />
        </View>
      </If>
    </ModalDialog>
  );
}

function SelectableChip(props: {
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
