import { safeAreaInsets, Scroll, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { formatTimeAgo } from "../../api/native";
import { CustomRuleProviderModal } from "../../components/CustomRuleProviderModal";
import { MergePlanSections } from "../../components/MergePlanSections";
import { ProfileModals } from "../../components/ProfileModals";
import { SubscriptionUsageBar } from "../../components/SubscriptionUsageBar";
import { createCustomRuleProvidersController } from "../../features/customRuleProviders";
import {
  type createProfilesController,
  type ProfilesSubTab,
} from "../../features/profiles";
import {
  customNodes,
  customRuleProviders,
  overrides,
  profiles,
  refreshMergePlan,
} from "../../store/appStore";
import {
  ActionButton,
  Card,
  Divider,
  EmptyState,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  ToggleSwitch,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

type ProfilesController = ReturnType<typeof createProfilesController>;

export function ProfilesPage(props: { ctrl: ProfilesController }) {
  const insets = safeAreaInsets();
  const rpCtrl = createCustomRuleProvidersController();

  return (
    <NavPage
      title={t("nav.profiles")}
      headerLargeTitle={false}
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
        <Scroll
          class="flex-1"
          keyboardDismissMode="on-drag"
          contentClass="px-4 pt-2 gap-4"
          contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
          scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
        >
          <Card class="p-3.5 gap-3">
            <SegmentedControl<ProfilesSubTab>
              compact
              fullWidth
              options={[
                { value: "profiles", label: t("profiles.mobileTabProfiles") },
                { value: "nodes", label: t("profiles.mobileTabNodes") },
                { value: "overrides", label: t("profiles.mobileTabOverrides") },
                { value: "compose", label: t("profiles.mobileTabCompose") },
              ]}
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
                    onPress={() => {
                      props.ctrl.createName.set("");
                      props.ctrl.createDesc.set("");
                      props.ctrl.createYaml.set(
                        "proxies: []\nproxy-groups:\n  - name: PROXY\n    type: select\n    proxies:\n      - DIRECT\nrules:\n  - MATCH,PROXY\n",
                      );
                      props.ctrl.showCreateModal.set("profile");
                    }}
                  />
                </If>
                <If when={props.ctrl.subTab() === "nodes"}>
                  <ActionButton
                    label={t("customNodes.importUri")}
                    icon="plus"
                    variant="primary"
                    size="sm"
                    onPress={() => props.ctrl.showNodeModal.set(true)}
                  />
                </If>
                <If when={props.ctrl.subTab() === "overrides"}>
                  <ActionButton
                    label={t("ruleProviders.subscribeBtn")}
                    icon="plus"
                    variant="primary"
                    size="sm"
                    onPress={() => rpCtrl.openCreate()}
                  />
                  <ActionButton
                    label={t("profiles.newOverride")}
                    size="sm"
                    onPress={() => {
                      props.ctrl.createName.set("");
                      props.ctrl.createDesc.set("");
                      props.ctrl.createYaml.set(
                        "prepend-rules:\n  - DOMAIN-SUFFIX,example.com,PROXY\n",
                      );
                      props.ctrl.showCreateModal.set("override");
                    }}
                  />
                </If>
                <ActionButton
                  label={t("profiles.previewMerged")}
                  size="sm"
                  onPress={() => void props.ctrl.openMergedPreview()}
                />
              </View>
            </If>
          </Card>

          <If when={props.ctrl.subTab() === "profiles"}>
            <Card class="p-3.5">
              <Text class="text-xs text-muted-foreground">
                {t("profiles.profilesHint")}
              </Text>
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
                                <StatusPill label={t("profiles.inMergePlanBadge")} tone="success" />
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

          <If when={props.ctrl.subTab() === "nodes"}>
            <Card class="p-3.5">
              <Text class="text-xs text-muted-foreground">{t("customNodes.hint")}</Text>
            </Card>

            <If
              when={customNodes().length > 0}
              else={
                <EmptyState
                  icon="network"
                  title={t("customNodes.emptyTitle")}
                  description={t("customNodes.emptyDesc")}
                  actionLabel={t("customNodes.importUri")}
                  onAction={() => props.ctrl.showNodeModal.set(true)}
                />
              }
            >
              <View class="gap-3">
                <Each of={customNodes()} key={(n) => n.id}>
                  {(n) => (
                    <Card>
                      <View class="gap-3">
                        <View class="flex-row items-center justify-between gap-3">
                          <View class="flex-1 gap-0.5">
                            <View class="flex-row items-center gap-2 flex-wrap">
                              <Text class="text-[14px] font-semibold text-foreground">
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
                    </Card>
                  )}
                </Each>
              </View>
            </If>
          </If>

          <If when={props.ctrl.subTab() === "overrides"}>
            <Card class="p-3.5">
              <Text class="text-xs text-muted-foreground">
                {t("profiles.overridesHint")}
              </Text>
            </Card>

            <Card class="gap-3">
              <SectionHeader
                title={t("ruleProviders.sectionTitle", {
                  count: customRuleProviders().length,
                })}
                subtitle={t("ruleProviders.sectionSub")}
                stackRightOnMobile
                right={
                  <ActionButton
                    label={t("ruleProviders.importLoyalsoldier")}
                    size="sm"
                    busy={rpCtrl.busy() === "preset"}
                    onPress={() => void rpCtrl.handleImportLoyalsoldier()}
                  />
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

            <View class="gap-3">
              <SectionHeader
                title={t("profiles.yamlRulesSectionTitle", { count: overrides().length })}
                subtitle={t("profiles.yamlRulesSectionSub")}
              />
              <Each of={overrides()} key={(o) => o.id}>
                {(o, idx) => (
                  <Card>
                    <View class="gap-3">
                      <View class="flex-row items-center justify-between gap-3">
                        <View class="flex-1 gap-0.5">
                          <View class="flex-row items-center gap-2">
                            <Text class="text-[14px] font-semibold text-foreground">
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
                            onPress={() =>
                              void props.ctrl.handleMoveOverride(o().id, "down")
                            }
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
                  </Card>
                )}
              </Each>
            </View>
          </If>

          <If when={props.ctrl.subTab() === "compose"}>
            <MergePlanSections
              layout="mobile"
              onPreviewMerged={() => void props.ctrl.openMergedPreview()}
              onJumpOverrides={() => props.ctrl.subTab.set("overrides")}
            />
          </If>
        </Scroll>

        <ProfileModals ctrl={props.ctrl} layout="mobile" />
        <CustomRuleProviderModal ctrl={rpCtrl} layout="mobile" />
      </View>
    </NavPage>
  );
}
