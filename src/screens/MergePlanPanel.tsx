import { computed, platform, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import {
  customNodes,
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
import {
  ActionButton,
  animateLayout,
  Card,
  Divider,
  SectionHeader,
  StatusPill,
  ToggleSwitch,
} from "../ui";

const EMPTY_RESOLVED: ResolvedMergePlan = {
  generalSource: null,
  proxiesSources: [],
  groupsSources: [],
  rulesSources: [],
  applyOverrides: true,
  isCustom: false,
};

export function MergePlanPanel(props: {
  onPreviewMerged: () => void;
  onJumpOverrides: () => void;
}) {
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
  const enabledCustomRules = computed(() => customRules().filter((r) => r.enabled).length);
  const enabledOverrides = computed(() => overrides().filter((o) => o.enabled));

  // Build ordered display list for rules section: enabled sources in exact priority order first, then inactive ones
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

  const toggleGroupsSource = (profileId: string, enabled: boolean) => {
    const next = currentExplicitPlan();
    const list = [...(next.groupsSources ?? resolved().groupsSources)];
    const idx = list.indexOf(profileId);
    if (enabled && idx < 0) list.push(profileId);
    if (!enabled && idx >= 0) list.splice(idx, 1);
    next.groupsSources = list;
    void commitPlan(next);
  };

  const toggleRulesSource = (sourceId: string, enabled: boolean) => {
    const next = currentExplicitPlan();
    const list = [...(next.rulesSources ?? resolved().rulesSources)];
    const idx = list.indexOf(sourceId);
    if (enabled && idx < 0) {
      // Custom rules go to top by default; profile rules append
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

  return (
    <View class="gap-4">
      {/* Live Composed Output Summary */}
      <Card class="gap-3.5">
        <SectionHeader
          title={t("mergePlan.summaryTitle")}
          subtitle={t("mergePlan.summarySub")}
          stackRightOnMobile
          right={
            <View class="flex-row items-center gap-2 flex-wrap">
              <StatusPill
                label={
                  resolved().isCustom
                    ? t("mergePlan.badgeCustom")
                    : t("mergePlan.badgeAuto")
                }
                tone={resolved().isCustom ? "primary" : "success"}
              />
              <If when={resolved().isCustom}>
                <ActionButton
                  label={t("mergePlan.resetDefault")}
                  size="sm"
                  busy={saving()}
                  onPress={() => void handleReset()}
                />
              </If>
              <ActionButton
                label={t("profiles.previewMerged")}
                size="sm"
                onPress={props.onPreviewMerged}
              />
            </View>
          }
        />

        <If
          when={platform.desktop}
          else={
            <View class="gap-2">
              <SummaryBox label={t("mergePlan.statGeneral")} value={generalName()} />
              <View class="flex-row gap-2">
                <SummaryBox
                  label={t("mergePlan.statNodes")}
                  value={String(summary().nodeCount)}
                  compact
                />
                <SummaryBox
                  label={t("mergePlan.statGroups")}
                  value={String(summary().groupCount)}
                  compact
                />
                <SummaryBox
                  label={t("mergePlan.statRules")}
                  value={String(summary().ruleCount)}
                  compact
                />
              </View>
            </View>
          }
        >
          <View class="flex-row flex-wrap gap-2.5">
            <SummaryBox label={t("mergePlan.statGeneral")} value={generalName()} wide />
            <SummaryBox label={t("mergePlan.statNodes")} value={String(summary().nodeCount)} />
            <SummaryBox label={t("mergePlan.statGroups")} value={String(summary().groupCount)} />
            <SummaryBox label={t("mergePlan.statRules")} value={String(summary().ruleCount)} />
          </View>
        </If>
      </Card>

      {/* Section 1: General Config (single-select) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secGeneralTitle")}
          subtitle={t("mergePlan.secGeneralSub")}
        />
        <View class="gap-2">
          <Each of={profiles()} key={(p) => p.id}>
            {(p) => {
              const selected = () => resolved().generalSource === p().id;
              return (
                <Button
                  selected={selected()}
                  onPress={() => selectGeneral(p().id)}
                  class={`flex-row items-center justify-between gap-3 rounded-(--radius) border px-3.5 py-2.5 transition-colors duration-150 ${
                    selected()
                      ? "bg-primary/10 border-primary"
                      : "bg-surface-elevated border-border hover:bg-accent"
                  }`}
                >
                  <View class="flex-1 gap-0.5">
                    <View class="flex-row items-center gap-2 flex-wrap">
                      <Text
                        class={`text-[13px] ${
                          selected() ? "font-semibold text-primary" : "font-medium text-foreground"
                        }`}
                      >
                        {p().name}
                      </Text>
                      <StatusPill
                        label={
                          p().kind === "remote"
                            ? t("mergePlan.kindRemote")
                            : t("mergePlan.kindLocal")
                        }
                        tone="neutral"
                      />
                    </View>
                    <Text class="text-[11px] text-muted-foreground">
                      {t("mergePlan.sourceProfileMeta", {
                        nodes: p().nodeCount,
                        groups: p().groupCount,
                        rules: p().ruleCount,
                      })}
                    </Text>
                  </View>
                  <If when={selected()}>
                    <StatusPill label={t("status.inUse")} tone="primary" />
                  </If>
                </Button>
              );
            }}
          </Each>
        </View>
      </Card>

      {/* Section 2: Proxies (multi-select aggregation) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secProxiesTitle")}
          subtitle={t("mergePlan.secProxiesSub")}
        />
        <View class="gap-2">
          <Each of={profiles()} key={(p) => p.id}>
            {(p) => {
              const checked = () => resolved().proxiesSources.includes(p().id);
              return (
                <SourceToggleRow
                  title={p().name}
                  badge={
                    p().kind === "remote" ? t("mergePlan.kindRemote") : t("mergePlan.kindLocal")
                  }
                  subtitle={t("mergePlan.sourceProfileMeta", {
                    nodes: p().nodeCount,
                    groups: p().groupCount,
                    rules: p().ruleCount,
                  })}
                  checked={checked()}
                  onChange={(v) => toggleProxiesSource(p().id, v)}
                />
              );
            }}
          </Each>

          <SourceToggleRow
            title={t("mergePlan.sourceCustomNodes")}
            badge={t("mergePlan.kindCustom")}
            badgeTone="primary"
            subtitle={t("mergePlan.sourceCustomNodesDesc", {
              enabled: enabledCustomNodes(),
              total: customNodes().length,
            })}
            checked={resolved().proxiesSources.includes("custom_nodes")}
            onChange={(v) => toggleProxiesSource("custom_nodes", v)}
          />
        </View>
      </Card>

      {/* Section 3: Policy Groups (multi-select merge) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secGroupsTitle")}
          subtitle={t("mergePlan.secGroupsSub")}
        />
        <View class="gap-2">
          <Each of={profiles()} key={(p) => p.id}>
            {(p) => {
              const checked = () => resolved().groupsSources.includes(p().id);
              return (
                <SourceToggleRow
                  title={p().name}
                  badge={
                    p().kind === "remote" ? t("mergePlan.kindRemote") : t("mergePlan.kindLocal")
                  }
                  subtitle={t("mergePlan.sourceProfileMeta", {
                    nodes: p().nodeCount,
                    groups: p().groupCount,
                    rules: p().ruleCount,
                  })}
                  checked={checked()}
                  onChange={(v) => toggleGroupsSource(p().id, v)}
                />
              );
            }}
          </Each>
        </View>
      </Card>

      {/* Section 4: Rules (multi-select + priority ordering) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secRulesTitle")}
          subtitle={t("mergePlan.secRulesSub")}
        />
        <View class="gap-2">
          <Each of={orderedRuleSources()} key={(item) => item.id}>
            {(item) => {
              const isCustom = () => item().id === "custom_rules";
              const prof = () => profiles().find((p) => p.id === item().id);
              const title = () =>
                isCustom() ? t("mergePlan.sourceCustomRules") : (prof()?.name ?? item().id);
              const badge = () =>
                isCustom()
                  ? t("mergePlan.kindCustom")
                  : prof()?.kind === "remote"
                    ? t("mergePlan.kindRemote")
                    : t("mergePlan.kindLocal");
              const subtitle = () =>
                isCustom()
                  ? t("mergePlan.sourceCustomRulesDesc", {
                      enabled: enabledCustomRules(),
                      total: customRules().length,
                    })
                  : t("mergePlan.sourceProfileMeta", {
                      nodes: prof()?.nodeCount ?? 0,
                      groups: prof()?.groupCount ?? 0,
                      rules: prof()?.ruleCount ?? 0,
                    });
              const activeCount = () => resolved().rulesSources.length;

              return (
                <View class="rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-2.5 gap-2">
                  <View class="flex-row items-center justify-between gap-3">
                    <View class="flex-1 gap-0.5">
                      <View class="flex-row items-center gap-2 flex-wrap">
                        <Text class="text-[13px] font-medium text-foreground">{title()}</Text>
                        <StatusPill
                          label={badge()}
                          tone={isCustom() ? "primary" : "neutral"}
                        />
                        <If when={item().enabled}>
                          <StatusPill
                            label={t("mergePlan.activePriority", { rank: item().rank + 1 })}
                            tone="success"
                          />
                        </If>
                      </View>
                      <Text class="text-[11px] text-muted-foreground">{subtitle()}</Text>
                    </View>
                    <ToggleSwitch
                      checked={item().enabled}
                      accessibilityLabel={title()}
                      onChange={(v) => toggleRulesSource(item().id, v)}
                    />
                  </View>

                  <If when={item().enabled && activeCount() > 1}>
                    <View class="flex-row items-center gap-2">
                      <If when={item().rank > 0}>
                        <ActionButton
                          label={t("common.moveUp")}
                          size="sm"
                          onPress={() => moveRuleSource(item().id, "up")}
                        />
                      </If>
                      <If when={item().rank + 1 < activeCount()}>
                        <ActionButton
                          label={t("common.moveDown")}
                          size="sm"
                          onPress={() => moveRuleSource(item().id, "down")}
                        />
                      </If>
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      </Card>

      {/* Section 5: YAML Overrides */}
      <Card class="gap-3">
        <View class="flex-row items-center justify-between gap-3">
          <View class="flex-1 gap-0.5">
            <Text class="text-[15px] font-semibold text-foreground">
              {t("mergePlan.secOverridesTitle")}
            </Text>
            <Text class="text-xs text-muted-foreground">
              {t("mergePlan.secOverridesSub")}
            </Text>
          </View>
          <ToggleSwitch
            checked={resolved().applyOverrides}
            accessibilityLabel={t("mergePlan.secOverridesTitle")}
            onChange={(v) => toggleApplyOverrides(v)}
          />
        </View>

        <Divider />

        <View class="flex-row items-center justify-between gap-3 flex-wrap">
          <View class="flex-row items-center gap-1.5 flex-wrap flex-1">
            <Text class="text-xs text-muted-foreground">
              {t("mergePlan.overridesEnabledCount", { count: enabledOverrides().length })}
            </Text>
            <Each of={enabledOverrides()} key={(o) => o.id}>
              {(o) => <StatusPill label={o().name} tone="primary" />}
            </Each>
          </View>
          <ActionButton
            label={t("mergePlan.overridesManageBtn")}
            size="sm"
            onPress={props.onJumpOverrides}
          />
        </View>
      </Card>
    </View>
  );
}

function SummaryBox(props: { label: string; value: string; wide?: boolean; compact?: boolean }) {
  return (
    <View
      class={`rounded-(--radius) border border-border bg-surface-elevated px-3 py-2 gap-0.5 ${
        props.compact ? "flex-1 min-w-0" : props.wide ? "flex-1 min-w-[180px]" : "min-w-[100px]"
      }`}
    >
      <Text class="line-clamp-1 text-[11px] text-muted-foreground">{props.label}</Text>
      <Text class="text-[14px] font-semibold text-foreground line-clamp-1">{props.value}</Text>
    </View>
  );
}

function SourceToggleRow(props: {
  title: string;
  badge: string;
  badgeTone?: "neutral" | "primary";
  subtitle: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <View class="flex-row items-center justify-between gap-3 rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-2.5">
      <View class="flex-1 gap-0.5">
        <View class="flex-row items-center gap-2 flex-wrap">
          <Text class="text-[13px] font-medium text-foreground">{props.title}</Text>
          <StatusPill label={props.badge} tone={props.badgeTone ?? "neutral"} />
        </View>
        <Text class="text-[11px] text-muted-foreground">{props.subtitle}</Text>
      </View>
      <ToggleSwitch
        checked={props.checked}
        accessibilityLabel={props.title}
        onChange={props.onChange}
      />
    </View>
  );
}