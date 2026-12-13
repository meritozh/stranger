import { Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { createQuickRuleController } from "../features/quickRule";
import { quickRuleDraft } from "../store/appStore";
import type { CustomRuleType } from "../types";
import {
  ActionButton,
  ModalDialog,
  SectionHeader,
  SelectField,
  TextField,
} from "../ui";

export function QuickRuleModal(props: { layout: "desktop" | "mobile" }) {
  const ctrl = createQuickRuleController();
  const isDesktop = () => props.layout === "desktop";

  const formContent = (
    <View class="gap-3">
      <View class={isDesktop() ? "flex-row gap-3" : "gap-3"}>
        <SelectField<CustomRuleType>
          label={t("customRules.typeLabel")}
          options={ctrl.ruleTypeOptions()}
          value={ctrl.ruleType}
          onChange={(v) => ctrl.ruleType.set(v)}
          widthClass={isDesktop() ? "w-36" : "w-full"}
        />
        <If when={ctrl.ruleType() !== "MATCH"}>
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

      <TextField
        label={t("customRules.noteLabel")}
        value={ctrl.noteText()}
        onChange={(v) => ctrl.noteText.set(v)}
        placeholder={t("customRules.notePlaceholder")}
      />

      <View class="gap-2">
        <View class="flex-row items-center justify-between gap-2">
          <Text class="text-xs font-medium text-muted-foreground">
            {t("customRules.targetLabel")}
          </Text>
          <Text class="flex-1 text-right line-clamp-1 text-xs font-semibold text-primary">
            {ctrl.targetText()}
          </Text>
        </View>

        <TextField
          search
          returnKeyType="search"
          value={ctrl.targetSearch()}
          onChange={(v) => ctrl.targetSearch.set(v)}
          placeholder={t("customRules.targetSearchPlaceholder")}
        />

        <View
          class="rounded-(--radius) border border-border bg-card/70 overflow-hidden"
          style={{ height: isDesktop() ? 220 : 190 }}
        >
          <Scroll class="flex-1" keyboardDismissMode="on-drag" contentClass="p-2.5 gap-2.5">
            <View class="gap-1.5">
              <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
                {t("customRules.targetBuiltin")}
              </Text>
              <View class="flex-row flex-wrap gap-1.5">
                <TargetChip
                  label={t("customRules.targetDirect")}
                  selected={ctrl.targetText() === "DIRECT"}
                  desktop={isDesktop()}
                  onPress={() => ctrl.targetText.set("DIRECT")}
                />
                <TargetChip
                  label={t("customRules.targetReject")}
                  selected={ctrl.targetText() === "REJECT"}
                  desktop={isDesktop()}
                  onPress={() => ctrl.targetText.set("REJECT")}
                />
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
                        selected={ctrl.targetText() === g()}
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
                        selected={ctrl.targetText() === n()}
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
    </View>
  );

  return (
    <ModalDialog
      open={quickRuleDraft() !== null}
      onClose={() => quickRuleDraft.set(null)}
      maxWidthClass="max-w-xl"
      accessibilityLabel={t("customRules.modalTitle")}
    >
      <SectionHeader
        title={t("customRules.modalTitle")}
        subtitle={t("customRules.modalSub")}
      />

      <If
        when={isDesktop()}
        else={
          <Scroll
            class="flex-1 min-h-0"
            keyboardDismissMode="on-drag"
            contentClass="gap-3 pb-[env(keyboard-inset-height)]"
          >
            {formContent}
          </Scroll>
        }
      >
        {formContent}
      </If>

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
                label={t("customRules.saveRule")}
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
            label={t("customRules.saveRule")}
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
      } border transition-colors duration-150 ${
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
