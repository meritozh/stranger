import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import {
  customBases,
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
  ruleProvidersSources: ["custom_rule_providers"],
  rulesSources: ["custom_rules"],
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
        ruleProviderCount: 0,
        ruleCount: 0,
        appliedOverrides: [],
      },
  );

  const generalName = computed(() => {
    const id = resolved().generalSource;
    if (!id) return t("mergePlan.noneSelected");
    return (
      profiles().find((p) => p.id === id)?.name ??
      customBases().find((b) => b.id === id)?.name ??
      id
    );
  });

  const enabledCustomNodes = computed(() => customNodes().filter((n) => n.enabled).length);
  const enabledCustomProvidersList = computed(() => customProviders().filter((p) => p.enabled));
  const enabledCustomProviders = computed(() => enabledCustomProvidersList().length);
  const enabledCustomGroupsList = computed(() => customGroups().filter((g) => g.enabled));
  const enabledCustomGroups = computed(() => enabledCustomGroupsList().length);
  const enabledCustomRules = computed(() => customRules().filter((r) => r.enabled).length);
  const enabledCustomRuleProvidersList = computed(() =>
    customRuleProviders().filter((p) => p.enabled),
  );
  const enabledCustomRuleProviders = computed(() => enabledCustomRuleProvidersList().length);
  const enabledOverrides = computed(() => overrides().filter((o) => o.enabled));

  const orderedRuleSources = computed(() => {
    const activeOrder = resolved().rulesSources;
    const allIds = ["custom_rules", ...profiles().map((p) => p.id)];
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
      ruleProvidersSources: cur?.ruleProvidersSources ?? [...res.ruleProvidersSources],
      rulesSources: cur?.rulesSources ?? [...res.rulesSources],
      applyOverrides: res.applyOverrides,
    };
  };

  const selectGeneral = (sourceId: string) => {
    const next = currentExplicitPlan();
    next.generalSource = sourceId;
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

  const toggleRuleProvidersSource = (sourceId: string, enabled: boolean) => {
    const next = currentExplicitPlan();
    const list = [...(next.ruleProvidersSources ?? resolved().ruleProvidersSources)];
    const idx = list.indexOf(sourceId);
    if (enabled && idx < 0) {
      if (sourceId === "custom_rule_providers") list.unshift(sourceId);
      else list.push(sourceId);
    }
    if (!enabled && idx >= 0) list.splice(idx, 1);
    next.ruleProvidersSources = list;
    animateLayout("ease");
    void commitPlan(next);
  };

  const toggleRulesSource = (sourceId: string, enabled: boolean) => {
    const next = currentExplicitPlan();
    const list = [...(next.rulesSources ?? resolved().rulesSources)];
    const idx = list.indexOf(sourceId);
    if (enabled && idx < 0) {
      if (sourceId === "custom_rules") list.unshift(sourceId);
      else list.push(sourceId);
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
    enabledCustomProvidersList,
    enabledCustomGroups,
    enabledCustomGroupsList,
    enabledCustomRules,
    enabledCustomRuleProviders,
    enabledCustomRuleProvidersList,
    enabledOverrides,
    orderedRuleSources,
    selectGeneral,
    toggleProxiesSource,
    toggleGroupsSource,
    toggleRuleProvidersSource,
    toggleRulesSource,
    moveRuleSource,
    toggleApplyOverrides,
    handleReset,
  };
}