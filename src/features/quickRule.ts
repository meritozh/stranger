import { computed, effect, signal, untracked } from "nsh";
import { t } from "nsh/i18n";
import { api, extractProxyGroups } from "../api/native";
import {
  coreStatus,
  customGroups,
  customRuleProviders,
  customRules,
  isProcessRuleType,
  proxiesMap,
  quickRuleDraft,
  refreshMergePlan,
  refreshRules,
  ruleProviders,
  showToast,
  supportsProcessRouting,
} from "../store/appStore";
import type { CustomRule } from "../types";
import { animateLayout } from "../ui";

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

export type QuickRuleInputMode = "form" | "yaml";
export type QuickRuleYamlMode = "append" | "replace";

export function ruleEffectiveNoResolve(r: CustomRule): boolean {
  if (typeof r.noResolve === "boolean") return r.noResolve;
  const upper = r.ruleType.trim().toUpperCase();
  return upper === "IP-CIDR" || upper === "IP-CIDR6";
}

export function formatCustomRulesAsYaml(list: CustomRule[]): string {
  if (list.length === 0) return "";
  const lines: string[] = ["rules:"];
  for (const r of list) {
    const rtype = r.ruleType.trim().toUpperCase();
    const target = r.target.trim();
    if (rtype === "MATCH") {
      lines.push(`  - MATCH,${target}`);
    } else if (ruleEffectiveNoResolve(r)) {
      lines.push(`  - ${rtype},${r.payload.trim()},${target},no-resolve`);
    } else {
      lines.push(`  - ${rtype},${r.payload.trim()},${target}`);
    }
  }
  return lines.join("\n") + "\n";
}

export function supportsNoResolveRuleType(ruleType: string): boolean {
  const upper = ruleType.trim().toUpperCase();
  return (
    upper === "IP-CIDR" ||
    upper === "IP-CIDR6" ||
    upper === "GEOIP" ||
    upper === "RULE-SET" ||
    upper === "SRC-IP-CIDR"
  );
}

export function createQuickRuleController() {
  const editingId = signal<string | null>(null);
  const inputMode = signal<QuickRuleInputMode>("form");
  const ruleType = signal<string>("DOMAIN-SUFFIX");
  const payloadText = signal("");
  const targetText = signal("DIRECT");
  const targetSearch = signal("");
  const noResolve = signal(false);
  const noteText = signal("");
  const yamlText = signal("");
  const yamlMode = signal<QuickRuleYamlMode>("append");
  const busy = signal(false);

  // Use untracked() for proxiesMap/coreStatus so background 1.5s polling never wipes user edits.
  effect(() => {
    const draft = quickRuleDraft();
    if (!draft) return;
    untracked(() => {
      editingId.set(draft.id ?? null);
      inputMode.set(draft.id ? "form" : (draft.mode ?? "form"));
      const normalizedType =
        !supportsProcessRouting && isProcessRuleType(draft.ruleType)
          ? "DOMAIN-SUFFIX"
          : draft.ruleType || "RULE-SET";
      ruleType.set(normalizedType);
      payloadText.set(draft.payload ?? "");
      targetSearch.set("");
      noteText.set(draft.note ?? "");
      if (typeof draft.noResolve === "boolean") {
        noResolve.set(draft.noResolve);
      } else {
        const upper = normalizedType.toUpperCase();
        noResolve.set(upper === "IP-CIDR" || upper === "IP-CIDR6");
      }
      const groups = extractProxyGroups(proxiesMap(), coreStatus().mode);
      const customGroupName = customGroups().find((g) => g.enabled)?.name;
      targetText.set(draft.target || groups[0]?.name || customGroupName || "DIRECT");
      yamlText.set("");
      yamlMode.set("append");
    });
  });

  const ruleTypeOptions = computed<Array<{ value: string; label: string }>>(() => {
    const opts: Array<{ value: string; label: string }> = [
      { value: "RULE-SET", label: t("customRules.typeRuleSet") },
      { value: "DOMAIN-SUFFIX", label: t("customRules.typeDomainSuffix") },
      { value: "DOMAIN", label: t("customRules.typeDomain") },
      { value: "DOMAIN-KEYWORD", label: t("customRules.typeKeyword") },
      { value: "IP-CIDR", label: t("customRules.typeIp") },
      { value: "IP-CIDR6", label: "IP-CIDR6" },
      { value: "GEOIP", label: "GEOIP" },
      { value: "GEOSITE", label: "GEOSITE" },
      { value: "MATCH", label: t("customRules.typeMatch") },
    ];
    if (supportsProcessRouting) {
      opts.splice(4, 0, { value: "PROCESS-NAME", label: t("customRules.typeProcess") });
    }
    const current = ruleType().trim().toUpperCase();
    if (current && !opts.some((o) => o.value === current)) {
      opts.unshift({ value: current, label: current });
    }
    return opts;
  });

  const availableRuleProviders = computed(() => {
    const names = new Set<string>();
    for (const rp of customRuleProviders()) {
      if (rp.name.trim()) names.add(rp.name.trim());
    }
    for (const key of Object.keys(ruleProviders())) {
      if (key.trim()) names.add(key.trim());
    }
    return Array.from(names);
  });

  const policyGroups = computed(() => {
    const q = targetSearch().trim().toLowerCase();
    const names = new Set<string>();
    for (const g of extractProxyGroups(proxiesMap(), coreStatus().mode)) {
      if (g.name !== "DIRECT" && g.name !== "REJECT") names.add(g.name);
    }
    for (const cg of customGroups()) {
      const n = cg.name.trim();
      if (cg.enabled && n && n !== "DIRECT" && n !== "REJECT") names.add(n);
    }
    return Array.from(names).filter((name) => !q || name.toLowerCase().includes(q));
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
    switch (ruleType().toUpperCase()) {
      case "PROCESS-NAME":
        return t("customRules.payloadPlaceholderProcess");
      case "IP-CIDR":
      case "IP-CIDR6":
        return t("customRules.payloadPlaceholderIp");
      case "RULE-SET":
        return t("customRules.payloadPlaceholderRuleSet");
      case "GEOIP":
        return "CN";
      case "GEOSITE":
        return "google";
      default:
        return t("customRules.payloadPlaceholderDomain");
    }
  });

  const handleRuleTypeChange = (nextType: string) => {
    ruleType.set(nextType);
    const upper = nextType.toUpperCase();
    if (!editingId()) {
      noResolve.set(upper === "IP-CIDR" || upper === "IP-CIDR6");
    } else if (!supportsNoResolveRuleType(upper)) {
      noResolve.set(false);
    }
  };

  const handleLoadCurrentYaml = () => {
    const formatted = formatCustomRulesAsYaml(customRules());
    if (!formatted) return;
    yamlText.set(formatted);
    yamlMode.set("replace");
  };

  const handleSave = async () => {
    if (!editingId() && inputMode() === "yaml") {
      const raw = yamlText().trim();
      if (!raw) return;
      busy.set(true);
      try {
        const res = await api.importCustomRulesYaml(raw, yamlMode());
        animateLayout("ease");
        customRules.set(res.rules);
        quickRuleDraft.set(null);
        showToast(t("customRules.yamlImportedToast", { count: res.added }), "success");
        await Promise.all([refreshRules(), refreshMergePlan()]);
      } catch (err) {
        showToast(String(err), "error");
      } finally {
        busy.set(false);
      }
      return;
    }

    const rt = ruleType().trim().toUpperCase();
    const rawPayload = rt === "MATCH" ? "" : payloadText().trim();
    const tgt = targetText().trim();
    if ((rt !== "MATCH" && !rawPayload) || !tgt) return;

    const editId = editingId();
    const useNoResolve = supportsNoResolveRuleType(rt) ? noResolve() : false;

    if (editId) {
      busy.set(true);
      try {
        const res = await api.createCustomRule({
          id: editId,
          ruleType: rt,
          payload: rawPayload,
          target: tgt,
          noResolve: useNoResolve,
          note: noteText().trim() || undefined,
        });
        customRules.set(res.rules);
        quickRuleDraft.set(null);
        showToast(t("customRules.savedToast"), "success");
        await Promise.all([refreshRules(), refreshMergePlan()]);
      } catch (err) {
        showToast(String(err), "error");
      } finally {
        busy.set(false);
      }
      return;
    }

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
          noResolve: useNoResolve,
          note: noteText().trim() || undefined,
        });
        customRules.set(res.rules);
      }
      animateLayout("ease");
      quickRuleDraft.set(null);
      const toastRule =
        rt === "MATCH"
          ? `MATCH,${tgt}`
          : payloads.length === 1
            ? `${rt},${payloads[0]},${tgt}`
            : `${rt} ×${payloads.length},${tgt}`;
      showToast(t("customRules.createdToast", { rule: toastRule }), "success");
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(false);
    }
  };

  return {
    editingId,
    inputMode,
    ruleType,
    payloadText,
    targetText,
    targetSearch,
    noResolve,
    noteText,
    yamlText,
    yamlMode,
    busy,
    ruleTypeOptions,
    availableRuleProviders,
    policyGroups,
    individualNodes,
    payloadPlaceholder,
    handleRuleTypeChange,
    handleLoadCurrentYaml,
    handleSave,
  };
}