import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import {
  customGroups,
  customNodes,
  customProviders,
  customRuleProviders,
  customRules,
  mergePlanState,
  overrides,
  profiles,
  refreshMergePlan,
  refreshProxies,
  refreshRules,
  showToast,
} from "../store/appStore";
import type { MergePlan, ResolvedMergePlan } from "../types";
import { animateLayout } from "../ui";

const EMPTY_RESOLVED: ResolvedMergePlan = {
  generalSource: null,
  proxiesSources: [],
  groupsSources: ["custom_groups"],
  rulesSources: ["custom_rules", "custom_rule_providers"],
  applyOverrides: true,
  isCustom: false,
};

export function createMergePlanController() {
  const saving = signal(false);

  const resolved = computed<ResolvedMergePlan>(
    () => mergePlanState()?.resolved ?? EMPTY_RESOLVED,
  );
  const summary = computed(
    () =>
      mergePlanState()?.summary ?? {
        nodeCount: 0,
        groupCount: 0,
        ruleCount: 0,
        appliedOverrides: [],
      },
  );

  const generalName = computed(() => {
    const id = resolved().generalSource;
    if (!id) return t("mergePlan.noneSelected");
    return profiles().find((p) => p.id === id)?.name ?? id;
  });

  const enabledCustomNodes = computed(() => customNodes().filter((n) => n.enabled).length);
  const enabledCustomProviders = computed(() => customProviders().filter((p) => p.enabled).length);
  const enabledCustomGroups = computed(() => customGroups().filter((g) => g.enabled).length);
  const enabledCustomRules = computed(() => customRules().filter((r) => r.enabled).length);
  const enabledCustomRuleProviders = computed(
    () => customRuleProviders().filter((p) => p.enabled).length,
  );
  const enabledOverrides = computed(() => overrides().filter((o) => o.enabled));

  const orderedRuleSources = computed(() => {
    const activeOrder = resolved().rulesSources;
    const allIds = ["custom_rules", "custom_rule_providers", ...profiles().map((p) => p.id)];
    const activeSet = new Set(activeOrder);
    const activeList = activeOrder.filter((id) => allIds.includes(id));
    const inactiveList = allIds.filter((id) => !activeSet.has(id));
    return [...activeList, ...inactiveList].map((id) => {
      const rank = activeOrder.indexOf(id);
      return { id, enabled: rank >= 0, rank };
    });
  });

  const commitPlan = async (next: MergePlan) => {
    saving.set(true);
    try {
      const res = await api.saveMergePlan(next);
      mergePlanState.set(res);
      showToast(t("mergePlan.savedToast"), "success");
      await Promise.all([refreshProxies(), refreshRules()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      saving.set(false);
    }
  };

  const currentExplicitPlan = (): MergePlan => {
    const cur = mergePlanState()?.plan;
    const res = resolved();
    return {
      generalSource: cur?.generalSource ?? res.generalSource,
      proxiesSources: cur?.proxiesSources ?? [...res.proxiesSources],
      groupsSources: cur?.groupsSources ?? [...res.groupsSources],
      rulesSources: cur?.rulesSources ?? [...res.rulesSources],
      applyOverrides: res.applyOverrides,
    };
  };

  const selectGeneral = (profileId: string) => {
    const next = currentExplicitPlan();
    next.generalSource = profileId;
    void commitPlan(next);
  };

  const toggleProxiesSource = (sourceId: string, enabled: boolean) => {
    const next = currentExplicitPlan();
    const list = [...(next.proxiesSources ?? resolved().proxiesSources)];
    const idx = list.indexOf(sourceId);
    if (enabled && idx < 0) list.push(sourceId);
    if (!enabled && idx >= 0) list.splice(idx, 1);
    next.proxiesSources = list;
    void commitPlan(next);
  };

  const toggleGroupsSource = (sourceId: string, enabled: boolean) => {
    const next = currentExplicitPlan();
    const list = [...(next.groupsSources ?? resolved().groupsSources)];
    const idx = list.indexOf(sourceId);
    if (enabled && idx < 0) {
      if (sourceId === "custom_groups") list.unshift(sourceId);
      else list.push(sourceId);
    }
    if (!enabled && idx >= 0) list.splice(idx, 1);
    next.groupsSources = list;
    if (sourceId === "custom_groups") animateLayout("ease");
    void commitPlan(next);
  };

  const toggleRulesSource = (sourceId: string, enabled: boolean) => {
    const next = currentExplicitPlan();
    const list = [...(next.rulesSources ?? resolved().rulesSources)];
    const idx = list.indexOf(sourceId);
    if (enabled && idx < 0) {
      if (sourceId === "custom_rules") list.unshift(sourceId);
      else if (sourceId === "custom_rule_providers") {
        const crIdx = list.indexOf("custom_rules");
        list.splice(crIdx >= 0 ? crIdx + 1 : 0, 0, sourceId);
      } else list.push(sourceId);
    }
    if (!enabled && idx >= 0) list.splice(idx, 1);
    next.rulesSources = list;
    animateLayout("ease");
    void commitPlan(next);
  };

  const moveRuleSource = (sourceId: string, direction: "up" | "down") => {
    const next = currentExplicitPlan();
    const list = [...(next.rulesSources ?? resolved().rulesSources)];
    const idx = list.indexOf(sourceId);
    if (idx < 0) return;
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= list.length) return;
    const tmp = list[idx];
    list[idx] = list[swapIdx];
    list[swapIdx] = tmp;
    next.rulesSources = list;
    animateLayout("ease");
    void commitPlan(next);
  };

  const toggleApplyOverrides = (enabled: boolean) => {
    const next = currentExplicitPlan();
    next.applyOverrides = enabled;
    void commitPlan(next);
  };

  const handleReset = async () => {
    saving.set(true);
    try {
      const res = await api.resetMergePlan();
      animateLayout("ease");
      mergePlanState.set(res);
      showToast(t("mergePlan.resetToast"), "info");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      saving.set(false);
    }
  };

  return {
    saving,
    resolved,
    summary,
    generalName,
    enabledCustomNodes,
    enabledCustomProviders,
    enabledCustomGroups,
    enabledCustomRules,
    enabledCustomRuleProviders,
    enabledOverrides,
    orderedRuleSources,
    selectGeneral,
    toggleProxiesSource,
    toggleGroupsSource,
    toggleRulesSource,
    moveRuleSource,
    toggleApplyOverrides,
    handleReset,
  };
}
