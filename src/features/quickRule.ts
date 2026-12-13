import { computed, effect, signal, untracked } from "nsh";
import { t } from "nsh/i18n";
import { api, extractProxyGroups } from "../api/native";
import {
  coreStatus,
  customRules,
  isProcessRuleType,
  proxiesMap,
  quickRuleDraft,
  refreshMergePlan,
  refreshRules,
  showToast,
  supportsProcessRouting,
} from "../store/appStore";
import type { CustomRuleType } from "../types";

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

export function createQuickRuleController() {
  const ruleType = signal<CustomRuleType>("DOMAIN-SUFFIX");
  const payloadText = signal("");
  const targetText = signal("DIRECT");
  const targetSearch = signal("");
  const noteText = signal("");
  const busy = signal(false);

  // Use untracked() for proxiesMap/coreStatus so background 1.5s polling never wipes user edits.
  effect(() => {
    const draft = quickRuleDraft();
    if (!draft) return;
    untracked(() => {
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
  });

  const ruleTypeOptions = computed<Array<{ value: CustomRuleType; label: string }>>(() => {
    const opts: Array<{ value: CustomRuleType; label: string }> = [
      { value: "DOMAIN-SUFFIX", label: t("customRules.typeDomainSuffix") },
      { value: "DOMAIN", label: t("customRules.typeDomain") },
      { value: "DOMAIN-KEYWORD", label: t("customRules.typeKeyword") },
      { value: "IP-CIDR", label: t("customRules.typeIp") },
      { value: "RULE-SET", label: t("customRules.typeRuleSet") },
      { value: "MATCH", label: t("customRules.typeMatch") },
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
      case "RULE-SET":
        return t("customRules.payloadPlaceholderRuleSet");
      default:
        return t("customRules.payloadPlaceholderDomain");
    }
  });

  const handleSave = async () => {
    const rt = ruleType();
    const rawPayload = rt === "MATCH" ? "" : payloadText().trim();
    const tgt = targetText().trim();
    if ((rt !== "MATCH" && !rawPayload) || !tgt) return;
    const payloads =
      rt === "MATCH"
        ? [""]
        : Array.from(
            new Set(
              rawPayload
                .split(/[,，\n]/)
                .map((s) => s.trim())
                .filter(Boolean),
            ),
          );
    if (payloads.length === 0) return;
    busy.set(true);
    try {
      for (const p of payloads) {
        const res = await api.createCustomRule({
          ruleType: rt,
          payload: p,
          target: tgt,
          note: noteText().trim() || undefined,
        });
        customRules.set(res.rules);
      }
      quickRuleDraft.set(null);
      const toastRule =
        rt === "MATCH"
          ? `MATCH,${tgt}`
          : payloads.length === 1
            ? `${rt},${payloads[0]},${tgt}`
            : `${rt} ×${payloads.length},${tgt}`;
      showToast(
        t("customRules.createdToast", { rule: toastRule }),
        "success",
      );
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(false);
    }
  };

  return {
    ruleType,
    payloadText,
    targetText,
    targetSearch,
    noteText,
    busy,
    ruleTypeOptions,
    policyGroups,
    individualNodes,
    payloadPlaceholder,
    handleSave,
  };
}
