import { platform, Scroll, Text, View } from "nsh";
import { t } from "nsh/i18n";
import type {
  createCustomRuleProvidersController,
  RuleProviderInputMode,
  RuleProviderYamlMode,
} from "../features/customRuleProviders";
import { customRuleProviders } from "../store/appStore";
import type {
  RuleProviderBehavior,
  RuleProviderFormat,
  RuleProviderType,
} from "../types";
import {
  ActionButton,
  animateLayout,
  CodeEditor,
  ModalDialog,
  SectionHeader,
  SegmentedControl,
  TextField,
} from "../ui";

type CustomRuleProvidersController = ReturnType<typeof createCustomRuleProvidersController>;

const YAML_EXAMPLE_HINT = `rule-providers:
  reject:
    type: http
    behavior: domain
    url: "https://example.com/reject.txt"
    path: ./ruleset/reject.yaml
    interval: 86400`;

export function CustomRuleProviderModal(props: {
  ctrl: CustomRuleProvidersController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";
  const isYamlMode = () => !props.ctrl.editingId() && props.ctrl.inputMode() === "yaml";

  const modeOptions = (): Array<{ value: RuleProviderInputMode; label: string }> => [
    { value: "form", label: t("ruleProviders.modeForm") },
    { value: "yaml", label: t("ruleProviders.modeYaml") },
  ];

  const yamlModeOptions = (): Array<{ value: RuleProviderYamlMode; label: string }> => [
    { value: "merge", label: t("ruleProviders.yamlModeMerge") },
    { value: "replace", label: t("ruleProviders.yamlModeReplace") },
  ];

  const typeOptions: Array<{ value: RuleProviderType; label: string }> = [
    { value: "http", label: "http" },
    { value: "file", label: "file" },
  ];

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

  const formContent = (
    <View class="gap-3.5">
      <View class="gap-1.5">
        <Text class="text-xs font-medium text-foreground">
          {t("ruleProviders.typeLabel")}
        </Text>
        <SegmentedControl<RuleProviderType>
          options={typeOptions}
          value={props.ctrl.providerType}
          onChange={(v) => {
            animateLayout("ease");
            props.ctrl.providerType.set(v);
          }}
          fullWidth
        />
      </View>

      <TextField
        label={t("ruleProviders.nameLabel")}
        value={props.ctrl.nameText()}
        onChange={(v) => props.ctrl.handleNameChange(v)}
        placeholder={t("ruleProviders.namePlaceholder")}
      />

      <If when={props.ctrl.providerType() === "http"}>
        <TextField
          label={t("ruleProviders.urlLabel")}
          value={props.ctrl.urlText()}
          onChange={(v) => props.ctrl.handleUrlChange(v)}
          placeholder={t("ruleProviders.urlPlaceholder")}
          keyboardType="url"
        />
      </If>

      <TextField
        label={
          props.ctrl.providerType() === "file"
            ? t("ruleProviders.pathRequiredLabel")
            : t("ruleProviders.pathLabel")
        }
        value={props.ctrl.pathText()}
        onChange={(v) => props.ctrl.handlePathChange(v)}
        placeholder={t("ruleProviders.pathPlaceholder")}
      />

      <View class="gap-1.5">
        <Text class="text-xs font-medium text-foreground">
          {t("ruleProviders.behaviorLabel")}
        </Text>
        <SegmentedControl<RuleProviderBehavior>
          options={behaviorOptions}
          value={props.ctrl.behavior}
          onChange={(v) => props.ctrl.behavior.set(v)}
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
          onChange={(v) => props.ctrl.handleFormatChange(v)}
          fullWidth
        />
        <Text class="text-[11px] text-muted-foreground">
          {t("ruleProviders.formatHint")}
        </Text>
      </View>

      <If when={props.ctrl.providerType() === "http"}>
        <TextField
          label={t("ruleProviders.intervalLabel")}
          value={props.ctrl.intervalText()}
          onChange={(v) => props.ctrl.intervalText.set(v)}
          placeholder="86400"
          keyboardType="numeric"
        />
      </If>
    </View>
  );

  const yamlContent = (
    <View class="gap-3">
      <View class="flex-row items-center justify-between gap-2 flex-wrap">
        <SegmentedControl<RuleProviderYamlMode>
          compact
          options={yamlModeOptions()}
          value={props.ctrl.yamlMode}
          onChange={(v) => props.ctrl.yamlMode.set(v)}
        />
        <If when={customRuleProviders().length > 0}>
          <ActionButton
            label={t("ruleProviders.loadCurrentYaml")}
            size="sm"
            onPress={() => props.ctrl.handleLoadCurrentYaml()}
          />
        </If>
      </View>

      <CodeEditor
        value={props.ctrl.yamlText()}
        onChange={(v) => props.ctrl.yamlText.set(v)}
        language="yaml"
        class={isDesktop() ? "h-64" : "h-56"}
      />

      <View class="rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5 gap-1">
        <Text class="text-[11px] font-medium text-foreground">
          {t("ruleProviders.yamlHintTitle")}
        </Text>
        <Text class="text-[11px] text-muted-foreground">
          {t("ruleProviders.yamlHintDesc")}
        </Text>
        <Text
          class="text-[11px] text-muted-foreground pt-1"
          style={{ fontFamily: "Menlo" }}
        >
          {YAML_EXAMPLE_HINT}
        </Text>
      </View>
    </View>
  );

  return (
    <ModalDialog
      open={props.ctrl.showModal()}
      onClose={() => props.ctrl.showModal.set(false)}
      maxWidthClass={isYamlMode() ? "max-w-2xl" : "max-w-xl"}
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

      <If when={!props.ctrl.editingId()}>
        <SegmentedControl<RuleProviderInputMode>
          options={modeOptions()}
          value={props.ctrl.inputMode}
          onChange={(v) => {
            animateLayout("ease");
            props.ctrl.inputMode.set(v);
          }}
          fullWidth
        />
      </If>

      <Scroll
        class={isDesktop() ? "" : "flex-1 min-h-0"}
        keyboardDismissMode="on-drag"
        style={isDesktop() ? { maxHeight: platform.desktop ? 480 : undefined } : undefined}
        contentClass="gap-3.5 pb-[env(keyboard-inset-height)]"
      >
        <If when={isYamlMode()} else={formContent}>
          {yamlContent}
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
                onPress={() => props.ctrl.showModal.set(false)}
              />
            </View>
            <View class="flex-1">
              <ActionButton
                fullWidth
                label={
                  isYamlMode()
                    ? t("ruleProviders.yamlSaveBtn")
                    : t("ruleProviders.saveBtn")
                }
                variant="primary"
                busy={props.ctrl.busy()}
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
            label={
              isYamlMode()
                ? t("ruleProviders.yamlSaveBtn")
                : t("ruleProviders.saveBtn")
            }
            variant="primary"
            busy={props.ctrl.busy()}
            onPress={() => void props.ctrl.handleSave()}
          />
        </View>
      </If>
    </ModalDialog>
  );
}