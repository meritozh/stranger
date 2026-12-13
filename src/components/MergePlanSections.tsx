import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { createMergePlanController } from "../features/mergePlan";
import {
  customBases,
  customGroups,
  customNodes,
  customProviders,
  customRuleProviders,
  customRules,
  overrides,
  profiles,
} from "../store/appStore";
import {
  ActionButton,
  Card,
  Divider,
  SectionHeader,
  StatusPill,
  ToggleSwitch,
} from "../ui";

/**
 * Pure selection-only Merge Plan across the 5 mihomo configuration sections:
 * 1. Base (`base`)
 * 2. Proxy (`proxies` & `proxy-providers`)
 * 3. Proxy Group (`proxy-groups`)
 * 4. Rule Provider (`rule-providers`)
 * 5. Rule (`rules` + YAML rule patches)
 *
 * Creation, editing, and deletion of all resources happen in their respective Config tabs.
 */
export function MergePlanSections(props: {
  layout: "desktop" | "mobile";
  onPreviewMerged: () => void;
}) {
  const ctrl = createMergePlanController();
  const isDesktop = () => props.layout === "desktop";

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
                  ctrl.resolved().isCustom
                    ? t("mergePlan.badgeCustom")
                    : t("mergePlan.badgeAuto")
                }
                tone={ctrl.resolved().isCustom ? "primary" : "success"}
              />
              <If when={ctrl.resolved().isCustom}>
                <ActionButton
                  label={t("mergePlan.resetDefault")}
                  size="sm"
                  busy={ctrl.saving()}
                  onPress={() => void ctrl.handleReset()}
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
          when={isDesktop()}
          else={
            <View class="gap-2">
              <SummaryBox label={t("mergePlan.statGeneral")} value={ctrl.generalName()} />
              <View class="flex-row gap-2">
                <SummaryBox
                  label={t("mergePlan.statNodes")}
                  value={String(ctrl.summary().nodeCount)}
                  compact
                />
                <SummaryBox
                  label={t("mergePlan.statGroups")}
                  value={String(ctrl.summary().groupCount)}
                  compact
                />
              </View>
              <View class="flex-row gap-2">
                <SummaryBox
                  label={t("mergePlan.statRuleProviders")}
                  value={String(ctrl.summary().ruleProviderCount ?? 0)}
                  compact
                />
                <SummaryBox
                  label={t("mergePlan.statRules")}
                  value={String(ctrl.summary().ruleCount)}
                  compact
                />
              </View>
            </View>
          }
        >
          <View class="flex-row flex-wrap gap-2.5">
            <SummaryBox label={t("mergePlan.statGeneral")} value={ctrl.generalName()} wide />
            <SummaryBox
              label={t("mergePlan.statNodes")}
              value={String(ctrl.summary().nodeCount)}
            />
            <SummaryBox
              label={t("mergePlan.statGroups")}
              value={String(ctrl.summary().groupCount)}
            />
            <SummaryBox
              label={t("mergePlan.statRuleProviders")}
              value={String(ctrl.summary().ruleProviderCount ?? 0)}
            />
            <SummaryBox
              label={t("mergePlan.statRules")}
              value={String(ctrl.summary().ruleCount)}
            />
          </View>
        </If>
      </Card>

      {/* Section 1: Base (single-select from Profiles + Custom Bases) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secGeneralTitle")}
          subtitle={t("mergePlan.secGeneralSub")}
        />
        <View class="gap-2">
          <Each of={profiles()} key={(p) => p.id}>
            {(p) => {
              const selected = () => ctrl.resolved().generalSource === p().id;
              return (
                <SingleSelectRow
                  title={p().name}
                  badge={
                    p().kind === "remote"
                      ? t("mergePlan.kindRemote")
                      : t("mergePlan.kindLocal")
                  }
                  subtitle={t("mergePlan.sourceProfileMeta", {
                    nodes: p().nodeCount,
                    groups: p().groupCount,
                    rules: p().ruleCount,
                  })}
                  selected={selected()}
                  onPress={() => ctrl.selectGeneral(p().id)}
                />
              );
            }}
          </Each>
          <Each of={customBases()} key={(b) => b.id}>
            {(b) => {
              const selected = () => ctrl.resolved().generalSource === b().id;
              return (
                <SingleSelectRow
                  title={b().name}
                  badge={t("mergePlan.kindCustom")}
                  badgeTone="primary"
                  subtitle={b().description || t("customBases.defaultDesc")}
                  selected={selected()}
                  onPress={() => ctrl.selectGeneral(b().id)}
                />
              );
            }}
          </Each>
        </View>
      </Card>

      {/* Section 2: Proxy (multi-select from Profiles + Custom Proxy Nodes + Custom Proxy Providers) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secProxiesTitle")}
          subtitle={t("mergePlan.secProxiesSub")}
        />
        <View class="gap-2">
          <Each of={profiles()} key={(p) => p.id}>
            {(p) => (
              <SourceToggleRow
                title={p().name}
                badge={
                  p().kind === "remote"
                    ? t("mergePlan.kindRemote")
                    : t("mergePlan.kindLocal")
                }
                subtitle={t("mergePlan.sourceProfileMeta", {
                  nodes: p().nodeCount,
                  groups: p().groupCount,
                  rules: p().ruleCount,
                })}
                checked={ctrl.resolved().proxiesSources.includes(p().id)}
                onChange={(v) => ctrl.toggleProxiesSource(p().id, v)}
              />
            )}
          </Each>

          <SourceToggleRow
            title={t("mergePlan.sourceCustomNodes")}
            badge={t("mergePlan.kindCustom")}
            badgeTone="primary"
            subtitle={t("mergePlan.sourceCustomNodesDesc", {
              enabled: ctrl.enabledCustomNodes(),
              total: customNodes().length,
            })}
            checked={ctrl.resolved().proxiesSources.includes("custom_nodes")}
            onChange={(v) => ctrl.toggleProxiesSource("custom_nodes", v)}
          />

          <SourceToggleRow
            title={t("mergePlan.sourceCustomProviders")}
            badge={t("mergePlan.kindCustom")}
            badgeTone="primary"
            subtitle={t("mergePlan.sourceCustomProvidersDesc", {
              enabled: ctrl.enabledCustomProviders(),
              total: customProviders().length,
            })}
            checked={ctrl.resolved().proxiesSources.includes("custom_providers")}
            onChange={(v) => ctrl.toggleProxiesSource("custom_providers", v)}
            previewNames={ctrl.enabledCustomProvidersList().map((cp) => cp.name)}
          />
        </View>
      </Card>

      {/* Section 3: Proxy Group (multi-select from Custom Proxy Groups + Profiles) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secGroupsTitle")}
          subtitle={t("mergePlan.secGroupsSub")}
        />
        <View class="gap-2">
          <SourceToggleRow
            title={t("mergePlan.sourceCustomGroups")}
            badge={t("mergePlan.kindCustom")}
            badgeTone="primary"
            subtitle={t("mergePlan.sourceCustomGroupsDesc", {
              enabled: ctrl.enabledCustomGroups(),
              total: customGroups().length,
            })}
            checked={ctrl.resolved().groupsSources.includes("custom_groups")}
            onChange={(v) => ctrl.toggleGroupsSource("custom_groups", v)}
            previewNames={ctrl.enabledCustomGroupsList().map((g) => g.name)}
          />

          <Each of={profiles()} key={(p) => p.id}>
            {(p) => (
              <SourceToggleRow
                title={p().name}
                badge={
                  p().kind === "remote"
                    ? t("mergePlan.kindRemote")
                    : t("mergePlan.kindLocal")
                }
                subtitle={t("mergePlan.sourceProfileMeta", {
                  nodes: p().nodeCount,
                  groups: p().groupCount,
                  rules: p().ruleCount,
                })}
                checked={ctrl.resolved().groupsSources.includes(p().id)}
                onChange={(v) => ctrl.toggleGroupsSource(p().id, v)}
              />
            )}
          </Each>
        </View>
      </Card>

      {/* Section 4: Rule Provider (multi-select from Custom Rule Providers + Profiles) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secRuleProvidersTitle")}
          subtitle={t("mergePlan.secRuleProvidersSub")}
        />
        <View class="gap-2">
          <SourceToggleRow
            title={t("mergePlan.sourceCustomRuleProviders")}
            badge={t("mergePlan.kindCustom")}
            badgeTone="primary"
            subtitle={t("mergePlan.sourceCustomRuleProvidersDesc", {
              enabled: ctrl.enabledCustomRuleProviders(),
              total: customRuleProviders().length,
            })}
            checked={ctrl.resolved().ruleProvidersSources.includes("custom_rule_providers")}
            onChange={(v) => ctrl.toggleRuleProvidersSource("custom_rule_providers", v)}
            previewNames={ctrl.enabledCustomRuleProvidersList().map((rp) => rp.name)}
          />

          <Each of={profiles()} key={(p) => p.id}>
            {(p) => (
              <SourceToggleRow
                title={p().name}
                badge={
                  p().kind === "remote"
                    ? t("mergePlan.kindRemote")
                    : t("mergePlan.kindLocal")
                }
                subtitle={t("mergePlan.sourceProfileRuleProviderMeta", {
                  ruleProviders: p().ruleProviderCount ?? 0,
                  rules: p().ruleCount,
                })}
                checked={ctrl.resolved().ruleProvidersSources.includes(p().id)}
                onChange={(v) => ctrl.toggleRuleProvidersSource(p().id, v)}
              />
            )}
          </Each>
        </View>
      </Card>

      {/* Section 5: Rule (multi-select + priority order + YAML rule patches toggle) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secRulesTitle")}
          subtitle={t("mergePlan.secRulesSub")}
        />
        <View class="gap-2">
          <Each of={ctrl.orderedRuleSources()} key={(item) => item.id}>
            {(item) => {
              const isCustomRules = () => item().id === "custom_rules";
              const isCustomRuleProviders = () => item().id === "custom_rule_providers";
              const isCustom = () => isCustomRules() || isCustomRuleProviders();
              const prof = () => profiles().find((p) => p.id === item().id);
              const title = () =>
                isCustomRules()
                  ? t("mergePlan.sourceCustomRules")
                  : isCustomRuleProviders()
                    ? t("mergePlan.sourceCustomRuleProviderRules")
                    : (prof()?.name ?? item().id);
              const badge = () =>
                isCustom()
                  ? t("mergePlan.kindCustom")
                  : prof()?.kind === "remote"
                    ? t("mergePlan.kindRemote")
                    : t("mergePlan.kindLocal");
              const subtitle = () =>
                isCustomRules()
                  ? t("mergePlan.sourceCustomRulesDesc", {
                      enabled: ctrl.enabledCustomRules(),
                      total: customRules().length,
                    })
                  : isCustomRuleProviders()
                    ? t("mergePlan.sourceCustomRuleProviderRulesDesc", {
                        enabled: ctrl.enabledCustomRuleProviders(),
                        total: customRuleProviders().length,
                      })
                    : t("mergePlan.sourceProfileMeta", {
                        nodes: prof()?.nodeCount ?? 0,
                        groups: prof()?.groupCount ?? 0,
                        rules: prof()?.ruleCount ?? 0,
                      });
              const activeCount = () => ctrl.resolved().rulesSources.length;

              return (
                <View class="rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-2.5 gap-2">
                  <View class="flex-row items-center justify-between gap-3">
                    <View class="flex-1 gap-0.5">
                      <View class="flex-row items-center gap-2 flex-wrap">
                        <Text class="text-[13px] font-medium text-foreground">
                          {title()}
                        </Text>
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
                      onChange={(v) => ctrl.toggleRulesSource(item().id, v)}
                    />
                  </View>

                  <If when={item().enabled && activeCount() > 1}>
                    <View class="flex-row items-center gap-2">
                      <If when={item().rank > 0}>
                        <ActionButton
                          label={t("common.moveUp")}
                          size="sm"
                          onPress={() => ctrl.moveRuleSource(item().id, "up")}
                        />
                      </If>
                      <If when={item().rank + 1 < activeCount()}>
                        <ActionButton
                          label={t("common.moveDown")}
                          size="sm"
                          onPress={() => ctrl.moveRuleSource(item().id, "down")}
                        />
                      </If>
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>

        <Divider />

        <SourceToggleRow
          title={t("mergePlan.sourceYamlOverrides")}
          badge={t("mergePlan.kindCustom")}
          badgeTone="primary"
          subtitle={t("mergePlan.sourceYamlOverridesDesc", {
            enabled: ctrl.enabledOverrides().length,
            total: overrides().length,
          })}
          checked={ctrl.resolved().applyOverrides}
          onChange={(v) => ctrl.toggleApplyOverrides(v)}
          previewNames={ctrl.enabledOverrides().map((o) => o.name)}
        />
      </Card>
    </View>
  );
}

function SummaryBox(props: { label: string; value: string; wide?: boolean; compact?: boolean }) {
  return (
    <View
      class={`rounded-(--radius) border border-border bg-surface-elevated px-3 py-2 gap-0.5 ${
        props.compact
          ? "flex-1 min-w-0"
          : props.wide
            ? "flex-1 min-w-[160px]"
            : "min-w-[92px]"
      }`}
    >
      <Text class="line-clamp-1 text-[11px] text-muted-foreground">{props.label}</Text>
      <Text class="text-[14px] font-semibold text-foreground line-clamp-1">
        {props.value}
      </Text>
    </View>
  );
}

function SingleSelectRow(props: {
  title: string;
  badge: string;
  badgeTone?: "neutral" | "primary";
  subtitle: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      selected={props.selected}
      onPress={props.onPress}
      class={`flex-row items-center justify-between gap-3 rounded-(--radius) border px-3.5 py-2.5 transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring ${
        props.selected
          ? "bg-primary/10 border-primary"
          : "bg-surface-elevated border-border hover:bg-accent"
      }`}
    >
      <View class="flex-1 gap-0.5">
        <View class="flex-row items-center gap-2 flex-wrap">
          <Text
            class={`text-[13px] ${
              props.selected ? "font-semibold text-primary" : "font-medium text-foreground"
            }`}
          >
            {props.title}
          </Text>
          <StatusPill label={props.badge} tone={props.badgeTone ?? "neutral"} />
        </View>
        <Text class="text-[11px] text-muted-foreground">{props.subtitle}</Text>
      </View>
      <If when={props.selected}>
        <StatusPill label={t("status.inUse")} tone="primary" />
      </If>
    </Button>
  );
}

function SourceToggleRow(props: {
  title: string;
  badge: string;
  badgeTone?: "neutral" | "primary";
  subtitle: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  previewNames?: string[];
}) {
  const cappedNames = () => (props.previewNames ?? []).slice(0, 6);
  const overflowCount = () => Math.max(0, (props.previewNames ?? []).length - 6);

  return (
    <View class="rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-2.5 gap-2">
      <View class="flex-row items-center justify-between gap-3">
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

      <If when={cappedNames().length > 0}>
        <View class="flex-row items-center gap-1.5 flex-wrap">
          <Each of={cappedNames()} key={(name) => name}>
            {(name) => <StatusPill label={name()} tone={props.checked ? "primary" : "neutral"} />}
          </Each>
          <If when={overflowCount() > 0}>
            <StatusPill label={`+${overflowCount()}`} tone="neutral" />
          </If>
        </View>
      </If>
    </View>
  );
}
