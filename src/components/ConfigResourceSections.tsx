import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatTimeAgo } from "../api/native";
import type {
  createProfilesController,
  ProfilesSubTab,
} from "../features/profiles";
import { overrides, profiles } from "../store/appStore";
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
import { SubscriptionUsageBar } from "./SubscriptionUsageBar";

type ProfilesController = ReturnType<typeof createProfilesController>;

export function ConfigWorkspace(props: {
  ctrl: ProfilesController;
  layout: "desktop" | "mobile";
}) {
  const isDesktop = () => props.layout === "desktop";
  const enabledOverridesCount = () => overrides().filter((o) => o.enabled).length;

  const tabOptions = (): Array<{ value: ProfilesSubTab; label: string }> => [
    {
      value: "profiles",
      label: isDesktop()
        ? t("profiles.tabProfiles", { count: profiles().length })
        : t("profiles.mobileTabProfiles"),
    },
    {
      value: "yaml",
      label: isDesktop()
        ? t("profiles.tabYaml", {
            enabled: enabledOverridesCount(),
            total: overrides().length,
          })
        : t("profiles.mobileTabYaml"),
    },
  ];

  return (
    <View class="gap-4">
      <Card class="p-3.5 gap-3">
        <View testID="config-toolbar" class="w-full gap-3">
          <View class="w-full flex-row items-center justify-between flex-wrap gap-2">
            <SegmentedControl<ProfilesSubTab>
              compact={!isDesktop()}
              fullWidth={!isDesktop()}
              options={tabOptions()}
              value={props.ctrl.subTab}
              onChange={(v) => props.ctrl.subTab.set(v)}
            />
          </View>

          <View class="w-full flex-row items-center gap-2 flex-wrap">
            <If when={props.ctrl.subTab() === "profiles"}>
              <ActionButton
                label={t("profiles.importSub")}
                icon="plus"
                variant="primary"
                size="sm"
                onPress={() => props.ctrl.showUrlModal.set(true)}
              />
              <ActionButton
                label={t("profiles.importFile")}
                size="sm"
                busy={props.ctrl.busy() === "import-file"}
                onPress={() => void props.ctrl.handleImportLocalFile()}
              />
              <ActionButton
                label={t("profiles.newLocalYaml")}
                size="sm"
                onPress={() => props.ctrl.openCreateProfileModal()}
              />
              <If when={profiles().some((p) => p.kind === "remote")}>
                <ActionButton
                  label={t("profiles.updateAll")}
                  icon="refresh"
                  size="sm"
                  busy={props.ctrl.busy() === "update-all"}
                  onPress={() => void props.ctrl.handleUpdateAllProfiles()}
                />
              </If>
            </If>

            <If when={props.ctrl.subTab() === "yaml"}>
              <ActionButton
                label={t("profiles.newOverride")}
                icon="plus"
                variant="primary"
                size="sm"
                onPress={() => props.ctrl.openCreateOverrideModal()}
              />
            </If>

            <ActionButton
              testID="config-preview-merged-btn"
              label={t("profiles.previewMerged")}
              size="sm"
              onPress={() => void props.ctrl.openMergedPreview()}
            />
          </View>
        </View>
      </Card>

      {/* Tab 1: Profiles (subscriptions & local YAML with node/group/rule counts & usage bars) */}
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
          <Card class="p-0 overflow-hidden">
            <Each of={profiles()} key={(p) => p.id}>
              {(p, idx) => {
                const active = () => props.ctrl.isActiveProfile(p().id);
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
                  <View>
                    <If when={idx() > 0}>
                      <Divider />
                    </If>
                    <View class={`p-4 gap-3 ${active() ? "bg-primary/5" : ""}`}>
                      <View class="gap-1">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[15px] font-semibold text-foreground">
                            {p().name}
                          </Text>
                          <If when={active()}>
                            <StatusPill
                              label={t("profiles.activeBadge")}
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
                          <If when={p().kind === "remote" && (p().updateIntervalHours ?? 0) > 0}>
                            <StatusPill
                              label={t("profiles.subMetaAuto", {
                                hours: p().updateIntervalHours ?? 0,
                              })}
                              tone="primary"
                            />
                          </If>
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

                      <View class="flex-row items-center gap-2 flex-wrap">
                        <If when={!active()}>
                          <ActionButton
                            label={t("profiles.useProfile")}
                            variant="primary"
                            size="sm"
                            busy={props.ctrl.busy() === `act:${p().id}`}
                            onPress={() => void props.ctrl.handleActivateProfile(p().id)}
                          />
                        </If>
                        <If when={p().kind === "remote"}>
                          <ActionButton
                            label={t("profiles.updateSub")}
                            icon="refresh"
                            size="sm"
                            busy={props.ctrl.busy() === `upd:${p().id}`}
                            onPress={() => void props.ctrl.handleUpdateProfile(p().id)}
                          />
                          <ActionButton
                            label={t("profiles.editSubOptions")}
                            icon="settings"
                            size="sm"
                            onPress={() => props.ctrl.openSubOptionsModal(p())}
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
                  </View>
                );
              }}
            </Each>
          </Card>
        </If>
      </If>

      {/* Tab 2: Custom YAML Patches (unified YAML overlay for proxies, providers, groups, rules, DNS) */}
      <If when={props.ctrl.subTab() === "yaml"}>
        <Card class="p-3.5">
          <Text class="text-xs text-muted-foreground">{t("profiles.overridesHint")}</Text>
        </Card>

        <Card class="gap-3">
          <SectionHeader
            title={t("profiles.yamlRulesSectionTitle", { count: overrides().length })}
            subtitle={t("profiles.yamlRulesSectionSub")}
            stackRightOnMobile
          />
          <If
            when={overrides().length > 0}
            else={
              <EmptyState
                icon="layers"
                title={t("profiles.yamlEmptyTitle")}
                description={t("profiles.yamlEmptyDesc")}
                actionLabel={t("profiles.newOverride")}
                onAction={() => props.ctrl.openCreateOverrideModal()}
              />
            }
          >
            <View>
              <Each of={overrides()} key={(o) => o.id}>
                {(o, idx) => (
                  <View>
                    <If when={idx() > 0}>
                      <Divider />
                    </If>
                    <View class="py-3 gap-2.5">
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
                  </View>
                )}
              </Each>
            </View>
          </If>
        </Card>
      </If>
    </View>
  );
}