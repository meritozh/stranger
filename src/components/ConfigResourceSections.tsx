import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatTimeAgo } from "../api/native";
import { createCustomGroupsController } from "../features/customGroups";
import {
  createCustomProvidersController,
  maskSensitiveUrl,
} from "../features/customProviders";
import { createCustomRuleProvidersController } from "../features/customRuleProviders";
import type {
  createProfilesController,
  ProfilesSubTab,
} from "../features/profiles";
import { createRulesController } from "../features/rules";
import {
  customBases,
  customGroups,
  customNodes,
  customProviders,
  customRuleProviders,
  overrides,
  profiles,
  refreshMergePlan,
} from "../store/appStore";
import type { CustomProxyGroup, CustomProxyProvider } from "../types";
import {
  ActionButton,
  Card,
  Divider,
  EmptyState,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  ToggleSwitch,
} from "../ui";
import { CustomGroupModal } from "./CustomGroupModal";
import { CustomProviderModal } from "./CustomProviderModal";
import { CustomRuleProviderModal } from "./CustomRuleProviderModal";
import { CustomRulesCard } from "./CustomRulesCard";
import { MergePlanSections } from "./MergePlanSections";
import { SubscriptionUsageBar } from "./SubscriptionUsageBar";

type ProfilesController = ReturnType<typeof createProfilesController>;

export function ConfigWorkspace(props: {
  ctrl: ProfilesController;
  layout: "desktop" | "mobile";
}) {
  const providerCtrl = createCustomProvidersController();
  const groupCtrl = createCustomGroupsController();
  const rpCtrl = createCustomRuleProvidersController();
  const rulesCtrl = createRulesController();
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

  const tabOptions = (): Array<{ value: ProfilesSubTab; label: string }> => [
    {
      value: "profiles",
      label: isDesktop()
        ? t("profiles.tabProfiles", { count: profiles().length })
        : t("profiles.mobileTabProfiles"),
    },
    { value: "base", label: t("profiles.tabBase") },
    { value: "proxy", label: t("profiles.tabProxy") },
    { value: "rule", label: t("profiles.tabRule") },
    {
      value: "compose",
      label: isDesktop() ? t("mergePlan.tabCompose") : t("profiles.mobileTabCompose"),
    },
  ];

  return (
    <View class="gap-4">
      <Card class="p-3.5 gap-3">
        <View
          class={
            isDesktop()
              ? "flex-row items-center justify-between flex-wrap gap-3"
              : "gap-3"
          }
        >
          <SegmentedControl<ProfilesSubTab>
            compact={!isDesktop()}
            fullWidth={!isDesktop()}
            options={tabOptions()}
            value={props.ctrl.subTab}
            onChange={(v) => {
              props.ctrl.subTab.set(v);
              if (v === "compose") void refreshMergePlan();
            }}
          />

          <If when={props.ctrl.subTab() !== "compose"}>
            <View class="flex-row items-center gap-2 flex-wrap">
              <If when={props.ctrl.subTab() === "profiles"}>
                <ActionButton
                  label={t("profiles.importSub")}
                  icon="plus"
                  variant="primary"
                  size="sm"
                  onPress={() => props.ctrl.showUrlModal.set(true)}
                />
                <ActionButton
                  label={t("profiles.newLocalYaml")}
                  size="sm"
                  onPress={() => props.ctrl.openCreateProfileModal()}
                />
              </If>

              <If when={props.ctrl.subTab() === "base"}>
                <ActionButton
                  label={t("customBases.createBtn")}
                  icon="plus"
                  variant="primary"
                  size="sm"
                  onPress={() => props.ctrl.openCreateBaseModal()}
                />
              </If>

              <ActionButton
                label={t("profiles.previewMerged")}
                size="sm"
                onPress={() => void props.ctrl.openMergedPreview()}
              />
            </View>
          </If>
        </View>
      </Card>

      {/* Tab 1: Complete Profiles */}
      <If when={props.ctrl.subTab() === "profiles"}>
        <Card class="p-3.5">
          <Text class="text-xs text-muted-foreground">{t("profiles.profilesHint")}</Text>
        </Card>

        <If
          when={profiles().length > 0}
          else={
            <EmptyState
              icon="layers"
              title={t("profiles.emptyTitle")}
              description={t("profiles.emptyDesc")}
              actionLabel={t("profiles.importAction")}
              onAction={() => props.ctrl.showUrlModal.set(true)}
            />
          }
        >
          <View class="gap-3">
            <Each of={profiles()} key={(p) => p.id}>
              {(p) => {
                const inPlan = () => props.ctrl.isProfileInMergePlan(p().id);
                const sub = () => p().subscriptionInfo;
                const pct = () => {
                  const s = sub();
                  if (!s || !s.total) return 0;
                  return Math.min(
                    100,
                    Math.round(((s.upload + s.download) / s.total) * 100),
                  );
                };

                return (
                  <Card class={inPlan() ? "border-primary/35 bg-surface-elevated" : ""}>
                    <View class="gap-3">
                      <View class="gap-1">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[15px] font-semibold text-foreground">
                            {p().name}
                          </Text>
                          <If when={inPlan()}>
                            <StatusPill
                              label={t("profiles.inMergePlanBadge")}
                              tone="success"
                            />
                          </If>
                          <StatusPill
                            label={
                              p().kind === "remote"
                                ? t("profiles.kindRemote")
                                : t("profiles.kindLocal")
                            }
                            tone="neutral"
                          />
                        </View>
                        <Text class="text-xs text-muted-foreground">
                          {t("profiles.metaSummary", {
                            nodes: p().nodeCount,
                            groups: p().groupCount,
                            rules: p().ruleCount,
                            time: formatTimeAgo(p().updatedAt),
                          })}
                        </Text>
                        <If when={p().url}>
                          <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                            {p().url}
                          </Text>
                        </If>
                      </View>

                      <If when={sub()}>
                        {(info) => <SubscriptionUsageBar info={info()} pct={pct()} />}
                      </If>

                      <Divider />

                      <View class="flex-row items-center gap-2 flex-wrap">
                        <If when={p().kind === "remote"}>
                          <ActionButton
                            label={t("profiles.updateSub")}
                            icon="refresh"
                            size="sm"
                            busy={props.ctrl.busy() === `upd:${p().id}`}
                            onPress={() => void props.ctrl.handleUpdateProfile(p().id)}
                          />
                        </If>
                        <ActionButton
                          label={t("common.editYaml")}
                          size="sm"
                          onPress={() =>
                            void props.ctrl.openEditor("profile", p().id, p().name)
                          }
                        />
                        <If when={profiles().length > 1}>
                          <ActionButton
                            label={t("common.delete")}
                            variant="danger"
                            size="sm"
                            onPress={() => void props.ctrl.handleDeleteProfile(p().id)}
                          />
                        </If>
                      </View>
                    </View>
                  </Card>
                );
              }}
            </Each>
          </View>
        </If>
      </If>

      {/* Tab 2: Standalone Base Configs */}
      <If when={props.ctrl.subTab() === "base"}>
        <Card class="p-3.5">
          <Text class="text-xs text-muted-foreground">{t("customBases.hint")}</Text>
        </Card>

        <If
          when={customBases().length > 0}
          else={
            <EmptyState
              icon="settings"
              title={t("customBases.emptyTitle")}
              description={t("customBases.emptyDesc")}
            />
          }
        >
          <View class="gap-3">
            <Each of={customBases()} key={(b) => b.id}>
              {(b) => {
                const inPlan = () => props.ctrl.isBaseInMergePlan(b().id);
                return (
                  <Card class={inPlan() ? "border-primary/35 bg-surface-elevated" : ""}>
                    <View class="gap-3">
                      <View class="gap-1">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[15px] font-semibold text-foreground">
                            {b().name}
                          </Text>
                          <StatusPill label={t("mergePlan.kindCustom")} tone="primary" />
                          <If when={inPlan()}>
                            <StatusPill
                              label={t("profiles.inMergePlanBadge")}
                              tone="success"
                            />
                          </If>
                        </View>
                        <Text class="text-xs text-muted-foreground">
                          {b().description || t("customBases.defaultDesc")}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {t("customBases.updatedAt", { time: formatTimeAgo(b().updatedAt) })}
                        </Text>
                      </View>

                      <Divider />

                      <View class="flex-row items-center gap-2 flex-wrap">
                        <ActionButton
                          label={t("common.editYaml")}
                          size="sm"
                          onPress={() => void props.ctrl.openEditor("base", b().id, b().name)}
                        />
                        <ActionButton
                          label={t("common.delete")}
                          variant="danger"
                          size="sm"
                          onPress={() => void props.ctrl.handleDeleteBase(b().id)}
                        />
                      </View>
                    </View>
                  </Card>
                );
              }}
            </Each>
          </View>
        </If>
      </If>

      {/* Tab 3: Proxy & Proxy Group */}
      <If when={props.ctrl.subTab() === "proxy"}>
        <Card class="p-3.5">
          <Text class="text-xs text-muted-foreground">{t("customNodes.hint")}</Text>
        </Card>

        {/* Item 1: Proxy (Nodes + Proxy Providers) */}
        <Card class="gap-3">
          <SectionHeader
            title={t("customNodes.sectionTitle", { count: customNodes().length })}
            subtitle={t("customNodes.sectionSub")}
            stackRightOnMobile
            right={
              <ActionButton
                label={t("customNodes.importUri")}
                icon="plus"
                variant="primary"
                size="sm"
                onPress={() => props.ctrl.showNodeModal.set(true)}
              />
            }
          />
          <If
            when={customNodes().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-1">
                {t("customNodes.emptyDesc")}
              </Text>
            }
          >
            <View class="gap-2.5">
              <Each of={customNodes()} key={(n) => n.id}>
                {(n) => (
                  <View class="rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-3 gap-2.5">
                    <View class="flex-row items-center justify-between gap-3">
                      <View class="flex-1 min-w-0 gap-0.5">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[13px] font-semibold text-foreground">
                            {n().name}
                          </Text>
                          <StatusPill label={n().proxyType} tone="neutral" />
                          <If when={n().enabled}>
                            <StatusPill label={t("status.enabled")} tone="success" />
                          </If>
                        </View>
                        <Text
                          class="text-xs text-muted-foreground"
                          style={{ fontFamily: "Menlo" }}
                        >
                          {n().server}:{n().port}
                        </Text>
                      </View>
                      <ToggleSwitch
                        checked={n().enabled}
                        accessibilityLabel={n().name}
                        onChange={(checked) =>
                          void props.ctrl.handleToggleCustomNode(n().id, checked)
                        }
                      />
                    </View>
                    <Divider />
                    <View class="flex-row items-center gap-2">
                      <ActionButton
                        label={t("common.delete")}
                        variant="danger"
                        size="sm"
                        onPress={() => void props.ctrl.handleDeleteCustomNode(n().id)}
                      />
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </Card>

        <Card class="gap-3">
          <SectionHeader
            title={t("customProviders.sectionTitle", { count: customProviders().length })}
            subtitle={t("customProviders.sectionSub")}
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
          <If
            when={customProviders().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-1">
                {t("customProviders.emptyDesc")}
              </Text>
            }
          >
            <View class="gap-2.5">
              <Each of={customProviders()} key={(cp) => cp.id}>
                {(cp) => (
                  <View class="rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-3 gap-2.5">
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
                          <If when={cp().enabled}>
                            <StatusPill label={t("status.enabled")} tone="success" />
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
                    <Divider />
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
        </Card>

        {/* Item 2: Proxy Group */}
        <Card class="gap-3">
          <SectionHeader
            title={t("customGroups.sectionTitle", { count: customGroups().length })}
            subtitle={t("customGroups.sectionSub")}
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
          <If
            when={customGroups().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-1">
                {t("customGroups.emptyDesc")}
              </Text>
            }
          >
            <View class="gap-2.5">
              <Each of={customGroups()} key={(g) => g.id}>
                {(g, idx) => (
                  <View class="rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-3 gap-2.5">
                    <View class="flex-row items-center justify-between gap-3">
                      <View class="flex-1 min-w-0 gap-0.5">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[13px] font-semibold text-foreground">
                            {g().name}
                          </Text>
                          <StatusPill label={g().groupType} tone="neutral" />
                          <If when={g().enabled}>
                            <StatusPill label={t("status.enabled")} tone="success" />
                          </If>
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
                    <Divider />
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
        </Card>
      </If>

      {/* Tab 4: Rule Provider & Rule */}
      <If when={props.ctrl.subTab() === "rule"}>
        <Card class="p-3.5">
          <Text class="text-xs text-muted-foreground">{t("profiles.overridesHint")}</Text>
        </Card>

        {/* Item 1: Rule Provider */}
        <Card class="gap-3">
          <SectionHeader
            title={t("ruleProviders.sectionTitle", {
              count: customRuleProviders().length,
            })}
            subtitle={t("ruleProviders.sectionSub")}
            stackRightOnMobile
            right={
              <View class="flex-row items-center gap-2 flex-wrap">
                <ActionButton
                  label={t("ruleProviders.subscribeBtn")}
                  icon="plus"
                  variant="primary"
                  size="sm"
                  onPress={() => rpCtrl.openCreate()}
                />
                <ActionButton
                  label={t("ruleProviders.importLoyalsoldier")}
                  size="sm"
                  busy={rpCtrl.busy() === "preset"}
                  onPress={() => void rpCtrl.handleImportLoyalsoldier()}
                />
              </View>
            }
          />
          <If
            when={customRuleProviders().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-1">
                {t("ruleProviders.emptyDesc")}
              </Text>
            }
          >
            <View class="gap-2.5">
              <Each of={customRuleProviders()} key={(rp) => rp.id}>
                {(rp, idx) => (
                  <View class="rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-3 gap-2.5">
                    <View class="flex-row items-center justify-between gap-3">
                      <View class="flex-1 min-w-0 gap-1">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[13px] font-semibold text-foreground">
                            {rp().name}
                          </Text>
                          <StatusPill label={rp().behavior} tone="neutral" />
                          <StatusPill label={rp().format} tone="neutral" />
                          <StatusPill label={rp().target} tone="primary" />
                          <If when={rp().noResolve && rp().behavior !== "domain"}>
                            <StatusPill label="no-resolve" tone="neutral" />
                          </If>
                          <If when={rp().enabled}>
                            <StatusPill label={t("status.enabled")} tone="success" />
                          </If>
                        </View>
                        <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                          {rp().url}
                        </Text>
                      </View>
                      <ToggleSwitch
                        checked={rp().enabled}
                        accessibilityLabel={rp().name}
                        onChange={(checked) => void rpCtrl.handleToggle(rp().id, checked)}
                      />
                    </View>
                    <Divider />
                    <View class="flex-row items-center gap-2 flex-wrap">
                      <ActionButton
                        label={t("common.edit")}
                        size="sm"
                        onPress={() => rpCtrl.openEdit(rp())}
                      />
                      <If when={idx() > 0}>
                        <ActionButton
                          label={t("common.moveUp")}
                          size="sm"
                          onPress={() => void rpCtrl.handleMove(rp().id, "up")}
                        />
                      </If>
                      <If when={idx() + 1 < customRuleProviders().length}>
                        <ActionButton
                          label={t("common.moveDown")}
                          size="sm"
                          onPress={() => void rpCtrl.handleMove(rp().id, "down")}
                        />
                      </If>
                      <ActionButton
                        label={t("common.delete")}
                        variant="danger"
                        size="sm"
                        onPress={() => void rpCtrl.handleDelete(rp().id)}
                      />
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </Card>

        {/* Item 2: Rule (Visual Custom Rules + YAML Rule Patches) */}
        <CustomRulesCard ctrl={rulesCtrl} />

        <Card class="gap-3">
          <SectionHeader
            title={t("profiles.yamlRulesSectionTitle", { count: overrides().length })}
            subtitle={t("profiles.yamlRulesSectionSub")}
            stackRightOnMobile
            right={
              <ActionButton
                label={t("profiles.newOverride")}
                icon="plus"
                size="sm"
                onPress={() => props.ctrl.openCreateOverrideModal()}
              />
            }
          />
          <If
            when={overrides().length > 0}
            else={
              <Text class="text-xs text-muted-foreground py-1">
                {t("profiles.yamlRulesSectionSub")}
              </Text>
            }
          >
            <View class="gap-2.5">
              <Each of={overrides()} key={(o) => o.id}>
                {(o, idx) => (
                  <View class="rounded-(--radius) border border-border bg-surface-elevated px-3.5 py-3 gap-2.5">
                    <View class="flex-row items-center justify-between gap-3">
                      <View class="flex-1 gap-0.5">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[13px] font-semibold text-foreground">
                            {o().name}
                          </Text>
                          <If when={o().enabled}>
                            <StatusPill label={t("status.enabled")} tone="success" />
                          </If>
                        </View>
                        <Text class="text-xs text-muted-foreground">
                          {o().description || t("dashboard.customOverrideDesc")}
                        </Text>
                      </View>
                      <ToggleSwitch
                        checked={o().enabled}
                        accessibilityLabel={o().name}
                        onChange={(checked) =>
                          void props.ctrl.handleToggleOverride(o().id, checked)
                        }
                      />
                    </View>
                    <Divider />
                    <View class="flex-row items-center gap-2 flex-wrap">
                      <ActionButton
                        label={t("common.editYaml")}
                        size="sm"
                        onPress={() =>
                          void props.ctrl.openEditor("override", o().id, o().name)
                        }
                      />
                      <If when={idx() > 0}>
                        <ActionButton
                          label={t("common.moveUp")}
                          size="sm"
                          onPress={() => void props.ctrl.handleMoveOverride(o().id, "up")}
                        />
                      </If>
                      <If when={idx() + 1 < overrides().length}>
                        <ActionButton
                          label={t("common.moveDown")}
                          size="sm"
                          onPress={() => void props.ctrl.handleMoveOverride(o().id, "down")}
                        />
                      </If>
                      <ActionButton
                        label={t("common.delete")}
                        variant="danger"
                        size="sm"
                        onPress={() => void props.ctrl.handleDeleteOverride(o().id)}
                      />
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </Card>
      </If>

      {/* Tab 5: Merge Plan (pure selection only across all 5 sections) */}
      <If when={props.ctrl.subTab() === "compose"}>
        <MergePlanSections
          layout={props.layout}
          onPreviewMerged={() => void props.ctrl.openMergedPreview()}
        />
      </If>

      <CustomProviderModal ctrl={providerCtrl} layout={props.layout} />
      <CustomGroupModal ctrl={groupCtrl} layout={props.layout} />
      <CustomRuleProviderModal ctrl={rpCtrl} layout={props.layout} />
    </View>
  );
}
