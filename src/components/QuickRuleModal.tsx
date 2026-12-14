import { platform, Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import {
  createQuickRuleController,
  supportsNoResolveRuleType,
  type QuickRuleInputMode,
  type QuickRuleYamlMode,
} from "../features/quickRule";
import { customRules, quickRuleDraft } from "../store/appStore";
import {
  ActionButton,
  animateLayout,
  CodeEditor,
  ModalDialog,
  SectionHeader,
  SegmentedControl,
  SelectField,
  TextField,
  ToggleRow,
} from "../ui";

const RULES_YAML_EXAMPLE = `rules:
  - RULE-SET,private,DIRECT
  - RULE-SET,reject,REJECT
  - DOMAIN,example.com,DIRECT
  - RULE-SET,gfw,PROXY
  - MATCH,DIRECT`;

export function QuickRuleModal(props: { layout: "desktop" | "mobile" }) {
  const ctrl = createQuickRuleController();
  const isDesktop = () => props.layout === "desktop";
  const isYamlMode = () => !ctrl.editingId() && ctrl.inputMode() === "yaml";

  const modeOptions = (): Array<{ value: QuickRuleInputMode; label: string }> => [
    { value: "form", label: t("customRules.modeForm") },
    { value: "yaml", label: t("customRules.modeYaml") },
  ];

  const yamlModeOptions = (): Array<{ value: QuickRuleYamlMode; label: string }> => [
    { value: "append", label: t("customRules.yamlModeAppend") },
    { value: "replace", label: t("customRules.yamlModeReplace") },
  ];

  const formContent = (
    <View class="gap-3">
      <View class={isDesktop() ? "flex-row gap-3" : "gap-3"}>
        <SelectField<string>
          label={t("customRules.typeLabel")}
          options={ctrl.ruleTypeOptions()}
          value={ctrl.ruleType}
          onChange={(v) => {
            animateLayout("ease");
            ctrl.handleRuleTypeChange(v);
          }}
          widthClass={isDesktop() ? "w-44" : "w-full"}
        />
        <If when={ctrl.ruleType().toUpperCase() !== "MATCH"}>
          <View class={isDesktop() ? "flex-1 min-w-0" : "w-full"}>
            <TextField
              label={t("customRules.payloadLabel")}
              value={ctrl.payloadText()}
              onChange={(v) => ctrl.payloadText.set(v)}
              placeholder={ctrl.payloadPlaceholder()}
            />
          </View>
        </If>
      </View>

      <If
        when={
          ctrl.ruleType().toUpperCase() === "RULE-SET" &&
          ctrl.availableRuleProviders().length > 0
        }
      >
        <View class="gap-1.5">
          <Text class="text-[11px] font-medium text-muted-foreground">
            {t("customRules.pickRuleProvider")}
          </Text>
          <View class="flex-row flex-wrap gap-1.5">
            <Each of={ctrl.availableRuleProviders()} key={(name) => name}>
              {(name) => (
                <TargetChip
                  label={name()}
                  selected={ctrl.payloadText().trim() === name()}
                  desktop={isDesktop()}
                  onPress={() => ctrl.payloadText.set(name())}
                />
              )}
            </Each>
          </View>
        </View>
      </If>

      <If when={supportsNoResolveRuleType(ctrl.ruleType())}>
        <ToggleRow
          title={t("customRules.noResolveLabel")}
          description={t("customRules.noResolveDesc")}
          checked={ctrl.noResolve()}
          onChange={(v) => ctrl.noResolve.set(v)}
        />
      </If>

      <View class="gap-2">
        <TextField
          label={t("customRules.targetLabel")}
          value={ctrl.targetText()}
          onChange={(v) => ctrl.targetText.set(v)}
          placeholder={t("customRules.targetPlaceholder")}
        />

        <TextField
          search
          returnKeyType="search"
          value={ctrl.targetSearch()}
          onChange={(v) => ctrl.targetSearch.set(v)}
          placeholder={t("customRules.targetSearchPlaceholder")}
        />

        <View
          class="rounded-(--radius) border border-border bg-card/70 overflow-hidden"
          style={{ height: isDesktop() ? 190 : 170 }}
        >
          <Scroll class="flex-1" keyboardDismissMode="on-drag" contentClass="p-2.5 gap-2.5">
            <View class="gap-1.5">
              <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
                {t("customRules.targetBuiltin")}
              </Text>
              <View class="flex-row flex-wrap gap-1.5">
                <TargetChip
                  label={t("customRules.targetDirect")}
                  selected={ctrl.targetText().trim() === "DIRECT"}
                  desktop={isDesktop()}
                  onPress={() => ctrl.targetText.set("DIRECT")}
                />
                <TargetChip
                  label={t("customRules.targetReject")}
                  selected={ctrl.targetText().trim() === "REJECT"}
                  desktop={isDesktop()}
                  onPress={() => ctrl.targetText.set("REJECT")}
                />
                <If when={!ctrl.policyGroups().includes("PROXY")}>
                  <TargetChip
                    label="PROXY"
                    selected={ctrl.targetText().trim() === "PROXY"}
                    desktop={isDesktop()}
                    onPress={() => ctrl.targetText.set("PROXY")}
                  />
                </If>
              </View>
            </View>

            <If when={ctrl.policyGroups().length > 0}>
              <View class="gap-1.5">
                <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
                  {t("customRules.targetGroups")}
                </Text>
                <View class="flex-row flex-wrap gap-1.5">
                  <Each of={ctrl.policyGroups()} key={(g) => g}>
                    {(g) => (
                      <TargetChip
                        label={g()}
                        selected={ctrl.targetText().trim() === g()}
                        desktop={isDesktop()}
                        onPress={() => ctrl.targetText.set(g())}
                      />
                    )}
                  </Each>
                </View>
              </View>
            </If>

            <If when={ctrl.individualNodes().length > 0}>
              <View class="gap-1.5">
                <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
                  {t("customRules.targetNodes")}
                </Text>
                <View class="flex-row flex-wrap gap-1.5">
                  <Each of={ctrl.individualNodes()} key={(n) => n}>
                    {(n) => (
                      <TargetChip
                        label={n()}
                        selected={ctrl.targetText().trim() === n()}
                        desktop={isDesktop()}
                        onPress={() => ctrl.targetText.set(n())}
                      />
                    )}
                  </Each>
                </View>
              </View>
            </If>
          </Scroll>
        </View>
      </View>

      <TextField
        label={t("customRules.noteLabel")}
        value={ctrl.noteText()}
        onChange={(v) => ctrl.noteText.set(v)}
        placeholder={t("customRules.notePlaceholder")}
      />
    </View>
  );

  const yamlContent = (
    <View class="gap-3">
      <View class="flex-row items-center justify-between gap-2 flex-wrap">
        <SegmentedControl<QuickRuleYamlMode>
          compact
          options={yamlModeOptions()}
          value={ctrl.yamlMode}
          onChange={(v) => ctrl.yamlMode.set(v)}
        />
        <If when={customRules().length > 0}>
          <ActionButton
            label={t("customRules.loadCurrentYaml")}
            size="sm"
            onPress={() => ctrl.handleLoadCurrentYaml()}
          />
        </If>
      </View>

      <CodeEditor
        value={ctrl.yamlText()}
        onChange={(v) => ctrl.yamlText.set(v)}
        language="yaml"
        class={isDesktop() ? "h-64" : "h-56"}
      />

      <View class="rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5 gap-1">
        <Text class="text-[11px] font-medium text-foreground">
          {t("customRules.yamlHintTitle")}
        </Text>
        <Text class="text-[11px] text-muted-foreground">
          {t("customRules.yamlHintDesc")}
        </Text>
        <Text
          class="text-[11px] text-muted-foreground pt-1"
          style={{ fontFamily: "Menlo" }}
        >
          {RULES_YAML_EXAMPLE}
        </Text>
      </View>
    </View>
  );

  return (
    <ModalDialog
      open={quickRuleDraft() !== null}
      onClose={() => quickRuleDraft.set(null)}
      maxWidthClass={isYamlMode() ? "max-w-2xl" : "max-w-xl"}
      accessibilityLabel={
        ctrl.editingId()
          ? t("customRules.modalEditTitle")
          : t("customRules.modalTitle")
      }
    >
      <SectionHeader
        title={
          ctrl.editingId()
            ? t("customRules.modalEditTitle")
            : t("customRules.modalTitle")
        }
        subtitle={t("customRules.modalSub")}
      />

      <If when={!ctrl.editingId()}>
        <SegmentedControl<QuickRuleInputMode>
          options={modeOptions()}
          value={ctrl.inputMode}
          onChange={(v) => {
            animateLayout("ease");
            ctrl.inputMode.set(v);
          }}
          fullWidth
        />
      </If>

      <Scroll
        class={isDesktop() ? "" : "flex-1 min-h-0"}
        keyboardDismissMode="on-drag"
        style={isDesktop() ? { maxHeight: platform.desktop ? 480 : undefined } : undefined}
        contentClass="gap-3 pb-[env(keyboard-inset-height)]"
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
                onPress={() => quickRuleDraft.set(null)}
              />
            </View>
            <View class="flex-1">
              <ActionButton
                fullWidth
                label={
                  isYamlMode()
                    ? t("customRules.yamlSaveBtn")
                    : t("customRules.saveRule")
                }
                variant="primary"
                busy={ctrl.busy()}
                onPress={() => void ctrl.handleSave()}
              />
            </View>
          </View>
        }
      >
        <View class="flex-row justify-end gap-2 pt-1">
          <ActionButton label={t("common.cancel")} onPress={() => quickRuleDraft.set(null)} />
          <ActionButton
            label={
              isYamlMode()
                ? t("customRules.yamlSaveBtn")
                : t("customRules.saveRule")
            }
            variant="primary"
            busy={ctrl.busy()}
            onPress={() => void ctrl.handleSave()}
          />
        </View>
      </If>
    </ModalDialog>
  );
}

function TargetChip(props: {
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