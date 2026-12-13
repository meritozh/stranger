import { computed, effect, platform, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { api, extractProxyGroups } from "../api/native";
import {
  coreStatus,
  customRules,
  isProcessRuleType,
  proxiesMap,
  quickRuleDraft,
  refreshRules,
  showToast,
  supportsProcessRouting,
} from "../store/appStore";
import type { CustomRuleType } from "../types";
import { ActionButton } from "./Button";
import { ModalDialog } from "./Dialog";
import { TextField } from "./Input";
import { SelectField } from "./Select";
import { SectionHeader } from "./Surface";

const GROUP_TYPES = new Set([
  "Selector",
  "URLTest",
  "Fallback",
  "LoadBalance",
  "Relay",
  "Smart",
  "Direct",
  "Reject",
]);

export function QuickRuleModal() {
  const ruleType = signal<CustomRuleType>("DOMAIN-SUFFIX");
  const payloadText = signal("");
  const targetText = signal("DIRECT");
  const targetSearch = signal("");
  const noteText = signal("");
  const busy = signal(false);

  effect(() => {
    const draft = quickRuleDraft();
    if (!draft) return;
    ruleType.set(
      !supportsProcessRouting && isProcessRuleType(draft.ruleType)
        ? "DOMAIN-SUFFIX"
        : draft.ruleType,
    );
    payloadText.set(draft.payload);
    targetSearch.set("");
    noteText.set(draft.note ?? "");
    const groups = extractProxyGroups(proxiesMap(), coreStatus().mode);
    targetText.set(draft.target || groups[0]?.name || "DIRECT");
  });

  const ruleTypeOptions = computed<Array<{ value: CustomRuleType; label: string }>>(() => {
    const opts: Array<{ value: CustomRuleType; label: string }> = [
      { value: "DOMAIN-SUFFIX", label: t("customRules.typeDomainSuffix") },
      { value: "DOMAIN", label: t("customRules.typeDomain") },
      { value: "DOMAIN-KEYWORD", label: t("customRules.typeKeyword") },
      { value: "IP-CIDR", label: t("customRules.typeIp") },
    ];
    if (supportsProcessRouting) {
      opts.splice(3, 0, { value: "PROCESS-NAME", label: t("customRules.typeProcess") });
    }
    return opts;
  });

  const policyGroups = computed(() => {
    const q = targetSearch().trim().toLowerCase();
    return extractProxyGroups(proxiesMap(), coreStatus().mode)
      .map((g) => g.name)
      .filter((name) => !q || name.toLowerCase().includes(q));
  });

  const individualNodes = computed(() => {
    const q = targetSearch().trim().toLowerCase();
    return Object.values(proxiesMap())
      .filter((p) => !GROUP_TYPES.has(p.type) && p.name !== "GLOBAL")
      .map((p) => p.name)
      .filter((name) => !q || name.toLowerCase().includes(q))
      .slice(0, 80);
  });

  const payloadPlaceholder = computed(() => {
    switch (ruleType()) {
      case "PROCESS-NAME":
        return t("customRules.payloadPlaceholderProcess");
      case "IP-CIDR":
        return t("customRules.payloadPlaceholderIp");
      default:
        return t("customRules.payloadPlaceholderDomain");
    }
  });

  const handleSave = async () => {
    const p = payloadText().trim();
    const tgt = targetText().trim();
    if (!p || !tgt) return;
    busy.set(true);
    try {
      const res = await api.createCustomRule({
        ruleType: ruleType(),
        payload: p,
        target: tgt,
        note: noteText().trim() || undefined,
      });
      customRules.set(res.rules);
      quickRuleDraft.set(null);
      showToast(
        t("customRules.createdToast", { rule: `${ruleType()},${p},${tgt}` }),
        "success",
      );
      await refreshRules();
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(false);
    }
  };

  const formContent = (
    <View class="gap-3">
      {/* Match Type (compact Select) + Match Value on one clean row */}
      <View class={platform.desktop ? "flex-row gap-3" : "gap-3"}>
        <SelectField<CustomRuleType>
          label={t("customRules.typeLabel")}
          options={ruleTypeOptions()}
          value={ruleType}
          onChange={(v) => ruleType.set(v)}
          widthClass={platform.desktop ? "w-36" : "w-full"}
        />
        <View class={platform.desktop ? "flex-1 min-w-0" : "w-full"}>
          <TextField
            label={t("customRules.payloadLabel")}
            value={payloadText()}
            onChange={(v) => payloadText.set(v)}
            placeholder={payloadPlaceholder()}
          />
        </View>
      </View>

      <TextField
        label={t("customRules.noteLabel")}
        value={noteText()}
        onChange={(v) => noteText.set(v)}
        placeholder={t("customRules.notePlaceholder")}
      />

      {/* Target Picker: Built-in + Policy Groups + Individual Proxy Nodes */}
      <View class="gap-2">
        <View class="flex-row items-center justify-between gap-2">
          <Text class="text-xs font-medium text-muted-foreground">
            {t("customRules.targetLabel")}
          </Text>
          <Text class="flex-1 text-right line-clamp-1 text-xs font-semibold text-primary">
            {targetText()}
          </Text>
        </View>

        <TextField
          search
          returnKeyType="search"
          value={targetSearch()}
          onChange={(v) => targetSearch.set(v)}
          placeholder={t("customRules.targetSearchPlaceholder")}
        />

        {/* Strictly bounded scroll viewport so 80+ nodes never overflow the modal */}
        <View
          class="rounded-(--radius) border border-border bg-card/70 overflow-hidden"
          style={{ height: platform.desktop ? 220 : 190 }}
        >
          <Scroll class="flex-1" keyboardDismissMode="on-drag" contentClass="p-2.5 gap-2.5">
            {/* Built-in DIRECT / REJECT */}
            <View class="gap-1.5">
              <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
                {t("customRules.targetBuiltin")}
              </Text>
              <View class="flex-row flex-wrap gap-1.5">
                <TargetChip
                  label={t("customRules.targetDirect")}
                  selected={targetText() === "DIRECT"}
                  onPress={() => targetText.set("DIRECT")}
                />
                <TargetChip
                  label={t("customRules.targetReject")}
                  selected={targetText() === "REJECT"}
                  onPress={() => targetText.set("REJECT")}
                />
              </View>
            </View>

            {/* Policy Groups */}
            <If when={policyGroups().length > 0}>
              <View class="gap-1.5">
                <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
                  {t("customRules.targetGroups")}
                </Text>
                <View class="flex-row flex-wrap gap-1.5">
                  <Each of={policyGroups()} key={(g) => g}>
                    {(g) => (
                      <TargetChip
                        label={g()}
                        selected={targetText() === g()}
                        onPress={() => targetText.set(g())}
                      />
                    )}
                  </Each>
                </View>
              </View>
            </If>

            {/* Individual Proxy Nodes */}
            <If when={individualNodes().length > 0}>
              <View class="gap-1.5">
                <Text class="text-[10px] font-semibold uppercase text-muted-foreground">
                  {t("customRules.targetNodes")}
                </Text>
                <View class="flex-row flex-wrap gap-1.5">
                  <Each of={individualNodes()} key={(n) => n}>
                    {(n) => (
                      <TargetChip
                        label={n()}
                        selected={targetText() === n()}
                        onPress={() => targetText.set(n())}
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
        when={platform.desktop}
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

      {/* Pinned Footer Actions */}
      <If
        when={platform.desktop}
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
                busy={busy()}
                onPress={() => void handleSave()}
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
            busy={busy()}
            onPress={() => void handleSave()}
          />
        </View>
      </If>
    </ModalDialog>
  );
}

function TargetChip(props: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Button
      selected={props.selected}
      onPress={props.onPress}
      class={`max-w-[240px] ${
        platform.desktop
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