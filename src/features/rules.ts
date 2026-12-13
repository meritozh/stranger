import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import {
  customRules,
  refreshMergePlan,
  refreshRules,
  ruleProviders,
  rules,
  showToast,
} from "../store/appStore";
import type { RuleItem } from "../types";
import { animateLayout } from "../ui";

export type RuleTypeFilter = "ALL" | "DOMAIN" | "IP" | "RULE-SET" | "MATCH";

export function matchDomainAgainstRules(domain: string, list: RuleItem[]): RuleItem | null {
  const target = domain.trim().toLowerCase();
  if (!target) return null;
  for (const r of list) {
    const ty = r.type.toUpperCase();
    const p = (r.payload || "").toLowerCase();
    if (ty === "DOMAIN" && target === p) return r;
    if (ty === "DOMAIN-SUFFIX" && (target === p || target.endsWith(`.${p}`))) return r;
    if (ty === "DOMAIN-KEYWORD" && p && target.includes(p)) return r;
    if (ty === "MATCH") return r;
  }
  return null;
}

export function ruleProxyTone(proxy: string): "success" | "destructive" | "primary" {
  const p = proxy.toUpperCase();
  if (p === "DIRECT") return "success";
  if (p === "REJECT" || p === "REJECT-DROP") return "destructive";
  return "primary";
}

export function createRulesController() {
  const search = signal("");
  const typeFilter = signal<RuleTypeFilter>("ALL");
  const testDomain = signal("");
  const updatingProvider = signal<string | null>(null);

  const providers = computed(() => Object.values(ruleProviders()));

  const filteredRules = computed(() => {
    const q = search().trim().toLowerCase();
    const tf = typeFilter();
    return rules()
      .filter((r) => {
        const upper = r.type.toUpperCase();
        if (tf === "DOMAIN" && !upper.includes("DOMAIN")) return false;
        if (tf === "IP" && !upper.includes("IP") && !upper.includes("GEOIP")) return false;
        if (tf === "RULE-SET" && !upper.includes("RULE-SET")) return false;
        if (tf === "MATCH" && upper !== "MATCH") return false;
        if (q) {
          const hay = `${r.type} ${r.payload} ${r.proxy}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice(0, 200);
  });

  const matchedRule = computed(() => matchDomainAgainstRules(testDomain(), rules()));

  const handleUpdateProvider = async (name: string) => {
    updatingProvider.set(name);
    try {
      await api.updateRuleProvider(name);
      await refreshRules();
      showToast(t("toast.ruleProviderUpdated", { name }), "success");
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      updatingProvider.set(null);
    }
  };

  const handleToggleCustomRule = async (id: string, enabled: boolean) => {
    try {
      const res = await api.toggleCustomRule(id, enabled);
      customRules.set(res.rules);
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleMoveCustomRule = async (id: string, direction: "up" | "down") => {
    try {
      const res = await api.moveCustomRule(id, direction);
      animateLayout("ease");
      customRules.set(res.rules);
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleDeleteCustomRule = async (id: string) => {
    try {
      const res = await api.deleteCustomRule(id);
      animateLayout("ease");
      customRules.set(res.rules);
      showToast(t("customRules.deletedToast"), "info");
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return {
    search,
    typeFilter,
    testDomain,
    updatingProvider,
    providers,
    filteredRules,
    matchedRule,
    handleUpdateProvider,
    handleToggleCustomRule,
    handleMoveCustomRule,
    handleDeleteCustomRule,
  };
}
