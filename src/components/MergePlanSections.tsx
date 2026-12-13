import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { createCustomGroupsController } from "../features/customGroups";
import {
  createCustomProvidersController,
  maskSensitiveUrl,
} from "../features/customProviders";
import { createMergePlanController } from "../features/mergePlan";
import {
  customGroups,
  customNodes,
  customProviders,
  customRuleProviders,
  customRules,
  openQuickRuleModal,
  profiles,
} from "../store/appStore";
import type { CustomProxyGroup, CustomProxyProvider } from "../types";
import {
  ActionButton,
  Card,
  Divider,
  SectionHeader,
  StatusPill,
  ToggleSwitch,
} from "../ui";
import { CustomGroupModal } from "./CustomGroupModal";
import { CustomProviderModal } from "./CustomProviderModal";

export function MergePlanSections(props: {
  layout: "desktop" | "mobile";
  onPreviewMerged: () => void;
  onJumpOverrides: () => void;
}) {
  const ctrl = createMergePlanController();
  const providerCtrl = createCustomProvidersController();
  const groupCtrl = createCustomGroupsController();
  const isDesktop = () => props.layout === "desktop";

  const describeCustomProvider = (p: CustomProxyProvider): string => {
    const parts: string[] = [];
    if (p.sourceKind === "http") {
      parts.push(`http · ${maskSensitiveUrl(p.url)}`);
    } else if (p.sourceKind === "profile") {
      const profName =
        profiles().find((pr) => pr.id === p.profileId)?.name ?? p.profileId ?? "-";
      parts.push(`${t("customProviders.sourceProfile")}: ${profName}`);
    } else {
      const countText =
        p.customNodeIds.length > 0
          ? String(p.customNodeIds.length)
          : t("common.all");
      parts.push(`${t("customProviders.sourceCustomNodes")} (${countText})`);
    }
    if (p.additionalPrefix.trim()) {
      parts.push(`prefix: ${p.additionalPrefix.trim()}`);
    }
    return parts.join(" · ");
  };

  const describeCustomGroup = (g: CustomProxyGroup): string => {
    const parts: string[] = [];
    if (g.memberMode === "include_all_proxies") {
      parts.push("include-all-proxies");
    } else if (g.memberMode === "include_all") {
      parts.push("include-all");
    } else if (g.memberMode === "providers") {
      parts.push(`use: ${g.useProviders.join(", ") || "-"}`);
    } else {
      parts.push(t("customGroups.manualCount", { count: g.proxies.length }));
    }
    if (g.memberMode !== "manual" && g.filter?.trim()) {
      parts.push(`filter: ${g.filter.trim()}`);
    }
    if (g.memberMode !== "manual" && g.proxies.length > 0) {
      parts.push(`+${g.proxies.length}`);
    }
    return parts.join(" · ");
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
              label={t("mergePlan.statRules")}
              value={String(ctrl.summary().ruleCount)}
            />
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
              const selected = () => ctrl.resolved().generalSource === p().id;
              return (
                <Button
                  selected={selected()}
                  onPress={() => ctrl.selectGeneral(p().id)}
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
                          selected()
                            ? "font-semibold text-primary"
                            : "font-medium text-foreground"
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

      {/* Section 2: Proxies & Proxy Providers (multi-select aggregation) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secProxiesTitle")}
          subtitle={t("mergePlan.secProxiesSub")}
          stackRightOnMobile
          right={
            <ActionButton
              label={t("customProviders.createBtn")}
              icon="plus"
              variant="primary"
              size="sm"
              onPress={providerCtrl.openCreate}
            />
          }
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
          />

          <If when={customProviders().length > 0}>
            <View class="gap-2 pl-2 border-l-2 border-primary/25">
              <Each of={customProviders()} key={(cp) => cp.id}>
                {(cp) => (
                  <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-2">
                    <View class="flex-row items-center justify-between gap-3">
                      <View class="flex-1 min-w-0 gap-0.5">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[13px] font-semibold text-foreground">
                            {cp().name}
                          </Text>
                          <StatusPill
                            label={cp().sourceKind === "http" ? "http" : "file"}
                            tone="neutral"
                          />
                          <If when={cp().dialerProxy.trim().length > 0}>
                            <StatusPill
                              label={`dialer: ${cp().dialerProxy.trim()}`}
                              tone="primary"
                            />
                          </If>
                        </View>
                        <Text class="text-[11px] text-muted-foreground line-clamp-1">
                          {describeCustomProvider(cp())}
                        </Text>
                      </View>
                      <ToggleSwitch
                        checked={cp().enabled}
                        accessibilityLabel={cp().name}
                        onChange={(v) => void providerCtrl.handleToggle(cp(), v)}
                      />
                    </View>
                    <View class="flex-row items-center gap-2 flex-wrap">
                      <ActionButton
                        label={t("common.edit")}
                        size="sm"
                        onPress={() => providerCtrl.openEdit(cp())}
                      />
                      <ActionButton
                        label={t("common.delete")}
                        variant="danger"
                        size="sm"
                        onPress={() => void providerCtrl.handleDelete(cp())}
                      />
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </View>
      </Card>

      <CustomProviderModal ctrl={providerCtrl} layout={props.layout} />

      {/* Section 3: Policy Groups (self-assembled custom groups + optional profile groups) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secGroupsTitle")}
          subtitle={t("mergePlan.secGroupsSub")}
          stackRightOnMobile
          right={
            <ActionButton
              label={t("customGroups.createBtn")}
              icon="plus"
              variant="primary"
              size="sm"
              onPress={groupCtrl.openCreate}
            />
          }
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
          />

          <If when={customGroups().length > 0}>
            <View class="gap-2 pl-2 border-l-2 border-primary/25">
              <Each of={customGroups()} key={(g) => g.id}>
                {(g, idx) => (
                  <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-2">
                    <View class="flex-row items-center justify-between gap-3">
                      <View class="flex-1 min-w-0 gap-0.5">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[13px] font-semibold text-foreground">
                            {g().name}
                          </Text>
                          <StatusPill label={g().groupType} tone="neutral" />
                        </View>
                        <Text class="text-[11px] text-muted-foreground line-clamp-1">
                          {describeCustomGroup(g())}
                        </Text>
                      </View>
                      <ToggleSwitch
                        checked={g().enabled}
                        accessibilityLabel={g().name}
                        onChange={(v) => void groupCtrl.handleToggle(g().id, v)}
                      />
                    </View>
                    <View class="flex-row items-center gap-2 flex-wrap">
                      <ActionButton
                        label={t("common.edit")}
                        size="sm"
                        onPress={() => groupCtrl.openEdit(g())}
                      />
                      <If when={idx() > 0}>
                        <ActionButton
                          label={t("common.moveUp")}
                          size="sm"
                          onPress={() => void groupCtrl.handleMove(g().id, "up")}
                        />
                      </If>
                      <If when={idx() + 1 < customGroups().length}>
                        <ActionButton
                          label={t("common.moveDown")}
                          size="sm"
                          onPress={() => void groupCtrl.handleMove(g().id, "down")}
                        />
                      </If>
                      <ActionButton
                        label={t("common.delete")}
                        variant="danger"
                        size="sm"
                        onPress={() => void groupCtrl.handleDelete(g().id)}
                      />
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>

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

      <CustomGroupModal ctrl={groupCtrl} layout={props.layout} />

      {/* Section 4: Rules (multi-select + priority ordering) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("mergePlan.secRulesTitle")}
          subtitle={t("mergePlan.secRulesSub")}
          stackRightOnMobile
          right={
            <ActionButton
              label={t("customRules.addRule")}
              icon="plus"
              variant="primary"
              size="sm"
              onPress={() =>
                openQuickRuleModal({
                  ruleType: "DOMAIN-SUFFIX",
                  payload: "",
                })
              }
            />
          }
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
                    ? t("mergePlan.sourceCustomRuleProviders")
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
                    ? t("mergePlan.sourceCustomRuleProvidersDesc", {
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
            checked={ctrl.resolved().applyOverrides}
            accessibilityLabel={t("mergePlan.secOverridesTitle")}
            onChange={(v) => ctrl.toggleApplyOverrides(v)}
          />
        </View>

        <Divider />

        <View class="flex-row items-center justify-between gap-3 flex-wrap">
          <View class="flex-row items-center gap-1.5 flex-wrap flex-1">
            <Text class="text-xs text-muted-foreground">
              {t("mergePlan.overridesEnabledCount", {
                count: ctrl.enabledOverrides().length,
              })}
            </Text>
            <Each of={ctrl.enabledOverrides()} key={(o) => o.id}>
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
        props.compact
          ? "flex-1 min-w-0"
          : props.wide
            ? "flex-1 min-w-[180px]"
            : "min-w-[100px]"
      }`}
    >
      <Text class="line-clamp-1 text-[11px] text-muted-foreground">{props.label}</Text>
      <Text class="text-[14px] font-semibold text-foreground line-clamp-1">
        {props.value}
      </Text>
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
