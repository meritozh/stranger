import { platform, Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import type { createCustomRuleProvidersController } from "../features/customRuleProviders";
import type { RuleProviderBehavior, RuleProviderFormat } from "../types";
import {
  ActionButton,
  animateLayout,
  ModalDialog,
  SectionHeader,
  SegmentedControl,
  TextField,
  ToggleRow,
} from "../ui";

type CustomRuleProvidersController = ReturnType<typeof createCustomRuleProvidersController>;

export function CustomRuleProviderModal(props: {
  ctrl: CustomRuleProvidersController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";

  const behaviorOptions: Array<{ value: RuleProviderBehavior; label: string }> = [
    { value: "domain", label: "domain" },
    { value: "ipcidr", label: "ipcidr" },
    { value: "classical", label: "classical" },
  ];

  const formatOptions: Array<{ value: RuleProviderFormat; label: string }> = [
    { value: "yaml", label: "yaml" },
    { value: "text", label: "text" },
    { value: "mrs", label: "mrs" },
  ];

  const targetChoices = () => {
    const out = ["DIRECT", "REJECT"];
    for (const name of props.ctrl.targetSuggestions()) {
      if (!out.includes(name)) out.push(name);
    }
    return out;
  };

  const formContent = (
    <View class="gap-3.5">
      <TextField
        label={t("ruleProviders.urlLabel")}
        value={props.ctrl.urlText()}
        onChange={(v) => props.ctrl.handleUrlChange(v)}
        placeholder={t("ruleProviders.urlPlaceholder")}
      />

      <TextField
        label={t("ruleProviders.nameLabel")}
        value={props.ctrl.nameText()}
        onChange={(v) => props.ctrl.handleNameChange(v)}
        placeholder={t("ruleProviders.namePlaceholder")}
      />

      <View class="gap-1.5">
        <Text class="text-xs font-medium text-foreground">
          {t("ruleProviders.behaviorLabel")}
        </Text>
        <SegmentedControl<RuleProviderBehavior>
          options={behaviorOptions}
          value={props.ctrl.behavior}
          onChange={(v) => {
            animateLayout("ease");
            props.ctrl.behavior.set(v);
            if (!props.ctrl.editingId()) {
              props.ctrl.noResolve.set(v === "ipcidr");
            } else if (v === "domain") {
              props.ctrl.noResolve.set(false);
            }
          }}
          fullWidth
        />
      </View>

      <View class="gap-1.5">
        <Text class="text-xs font-medium text-foreground">
          {t("ruleProviders.formatLabel")}
        </Text>
        <SegmentedControl<RuleProviderFormat>
          options={formatOptions}
          value={props.ctrl.format}
          onChange={(v) => props.ctrl.format.set(v)}
          fullWidth
        />
        <Text class="text-[11px] text-muted-foreground">
          {t("ruleProviders.formatHint")}
        </Text>
      </View>

      <If when={props.ctrl.behavior() !== "domain"}>
        <ToggleRow
          title={t("ruleProviders.noResolveLabel")}
          description={t("ruleProviders.noResolveDesc")}
          checked={props.ctrl.noResolve()}
          onChange={(v) => props.ctrl.noResolve.set(v)}
        />
      </If>

      <View class="gap-2">
        <TextField
          label={t("ruleProviders.targetLabel")}
          value={props.ctrl.targetText()}
          onChange={(v) => props.ctrl.targetText.set(v)}
          placeholder={t("ruleProviders.targetPlaceholder")}
        />
        <View class="flex-row flex-wrap gap-1.5">
          <Each of={targetChoices()} key={(item) => item}>
            {(item) => (
              <SelectableChip
                label={item()}
                selected={props.ctrl.targetText().trim() === item()}
                desktop={isDesktop()}
                onPress={() => props.ctrl.targetText.set(item())}
              />
            )}
          </Each>
        </View>
      </View>

      <TextField
        label={t("ruleProviders.intervalLabel")}
        value={props.ctrl.intervalText()}
        onChange={(v) => props.ctrl.intervalText.set(v)}
        placeholder="86400"
      />
    </View>
  );

  return (
    <ModalDialog
      open={props.ctrl.showModal()}
      onClose={() => props.ctrl.showModal.set(false)}
      maxWidthClass="max-w-xl"
      accessibilityLabel={
        props.ctrl.editingId()
          ? t("ruleProviders.modalEditTitle")
          : t("ruleProviders.modalCreateTitle")
      }
    >
      <SectionHeader
        title={
          props.ctrl.editingId()
            ? t("ruleProviders.modalEditTitle")
            : t("ruleProviders.modalCreateTitle")
        }
        subtitle={t("ruleProviders.modalSub")}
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
                label={t("ruleProviders.saveBtn")}
                variant="primary"
                busy={props.ctrl.busy() === "save"}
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
            label={t("ruleProviders.saveBtn")}
            variant="primary"
            busy={props.ctrl.busy() === "save"}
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
