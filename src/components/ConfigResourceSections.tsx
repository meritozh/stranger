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
  type ContextMenuEntry,
  Divider,
  DropdownMenu,
  EmptyState,
  IconButton,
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

  const toolbarMoreItems = (): ContextMenuEntry[] => {
    const items: ContextMenuEntry[] = [];
    if (props.ctrl.subTab() === "profiles") {
      items.push(
        {
          type: "item",
          id: "import-file",
          label: t("profiles.importFile"),
          icon: "layers",
          onSelect: () => void props.ctrl.handleImportLocalFile(),
        },
        {
          type: "item",
          id: "new-local-yaml",
          label: t("profiles.newLocalYaml"),
          icon: "plus",
          onSelect: () => props.ctrl.openCreateProfileModal(),
        },
        { type: "separator", id: "sep-preview" },
      );
    }
    items.push({
      type: "item",
      id: "preview-merged",
      label: t("profiles.previewMerged"),
      icon: "terminal",
      onSelect: () => void props.ctrl.openMergedPreview(),
    });
    return items;
  };

  return (
    <View class="gap-4">
      <Card class="p-3.5 gap-3">
        <View
          testID="config-toolbar"
          class={
            isDesktop()
              ? "w-full flex-row items-center justify-between gap-2.5 flex-wrap"
              : "w-full gap-2.5"
          }
        >
          <SegmentedControl<ProfilesSubTab>
            compact
            fullWidth={!isDesktop()}
            options={tabOptions()}
            value={props.ctrl.subTab}
            onChange={(v) => props.ctrl.subTab.set(v)}
          />

          <View
            class={`flex-row items-center gap-2 ${
              isDesktop() ? "" : "justify-between"
            }`}
          >
            <View class="flex-row items-center gap-2 flex-1">
              <If when={props.ctrl.subTab() === "profiles"}>
                <ActionButton
                  label={t("profiles.importSub")}
                  icon="plus"
                  variant="primary"
                  size="sm"
                  onPress={() => props.ctrl.showUrlModal.set(true)}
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
            </View>

            <DropdownMenu
              items={toolbarMoreItems}
              trigger={
                <IconButton
                  testID="config-more-btn"
                  icon="ellipsis"
                  accessibilityLabel={t("profiles.moreActions")}
                />
              }
            />
          </View>
        </View>
      </Card>

      {/* Tab 1: Profiles */}
      <If when={props.ctrl.subTab() === "profiles"}>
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

                const profileMenuItems = (): ContextMenuEntry[] => {
                  const item = p();
                  const entries: ContextMenuEntry[] = [];
                  if (item.kind === "remote") {
                    entries.push({
                      type: "item",
                      id: "sub-options",
                      label: t("profiles.editSubOptions"),
                      icon: "settings",
                      onSelect: () => props.ctrl.openSubOptionsModal(item),
                    });
                  }
                  entries.push({
                    type: "item",
                    id: "edit-yaml",
                    label: t("common.editYaml"),
                    icon: "terminal",
                    onSelect: () =>
                      void props.ctrl.openEditor("profile", item.id, item.name),
                  });
                  if (profiles().length > 1) {
                    entries.push(
                      { type: "separator", id: "sep-del" },
                      {
                        type: "item",
                        id: "delete",
                        label: t("common.delete"),
                        icon: "x",
                        destructive: true,
                        onSelect: () => void props.ctrl.handleDeleteProfile(item.id),
                      },
                    );
                  }
                  return entries;
                };

                return (
                  <View>
                    <If when={idx() > 0}>
                      <Divider />
                    </If>
                    <View class={`p-4 gap-3 ${active() ? "bg-primary/5" : ""}`}>
                      <View class="flex-row items-start justify-between gap-3">
                        <View class="flex-1 min-w-0 gap-1">
                          <View class="flex-row items-center gap-2 flex-wrap">
                            <Text class="text-[14px] font-semibold text-foreground">
                              {p().name}
                            </Text>
                            <If when={active()}>
                              <StatusPill
                                label={t("profiles.activeBadge")}
                                tone="success"
                              />
                            </If>
                            <If when={p().kind === "remote" && (p().updateIntervalHours ?? 0) > 0}>
                              <StatusPill
                                label={t("profiles.subMetaAuto", {
                                  hours: p().updateIntervalHours ?? 0,
                                })}
                                tone="neutral"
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
                        </View>

                        <If when={isDesktop()}>
                          <View class="flex-row items-center gap-1.5">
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
                            </If>
                            <DropdownMenu
                              items={profileMenuItems}
                              trigger={
                                <IconButton
                                  icon="ellipsis"
                                  accessibilityLabel={t("profiles.moreActions")}
                                />
                              }
                            />
                          </View>
                        </If>
                      </View>

                      <If when={sub()}>
                        {(info) => <SubscriptionUsageBar info={info()} pct={pct()} />}
                      </If>

                      <If when={!isDesktop()}>
                        <View class="flex-row items-center justify-between gap-2">
                          <View class="flex-row items-center gap-2 flex-wrap flex-1">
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
                            </If>
                            <ActionButton
                              label={t("common.editYaml")}
                              size="sm"
                              onPress={() =>
                                void props.ctrl.openEditor("profile", p().id, p().name)
                              }
                            />
                          </View>
                          <DropdownMenu
                            items={profileMenuItems}
                            trigger={
                              <IconButton
                                icon="ellipsis"
                                accessibilityLabel={t("profiles.moreActions")}
                              />
                            }
                          />
                        </View>
                      </If>
                    </View>
                  </View>
                );
              }}
            </Each>
          </Card>
        </If>
      </If>

      {/* Tab 2: Custom YAML Patches */}
      <If when={props.ctrl.subTab() === "yaml"}>
        <Card class="p-0 overflow-hidden">
          <If
            when={overrides().length > 0}
            else={
              <View class="p-4">
                <EmptyState
                  icon="layers"
                  title={t("profiles.yamlEmptyTitle")}
                  description={t("profiles.yamlEmptyDesc")}
                  actionLabel={t("profiles.newOverride")}
                  onAction={() => props.ctrl.openCreateOverrideModal()}
                />
              </View>
            }
          >
            <View>
              <Each of={overrides()} key={(o) => o.id}>
                {(o, idx) => {
                  const overrideMenuItems = (): ContextMenuEntry[] => {
                    const item = o();
                    const i = idx();
                    const entries: ContextMenuEntry[] = [];
                    if (i > 0) {
                      entries.push({
                        type: "item",
                        id: "move-up",
                        label: t("common.moveUp"),
                        onSelect: () => void props.ctrl.handleMoveOverride(item.id, "up"),
                      });
                    }
                    if (i + 1 < overrides().length) {
                      entries.push({
                        type: "item",
                        id: "move-down",
                        label: t("common.moveDown"),
                        onSelect: () => void props.ctrl.handleMoveOverride(item.id, "down"),
                      });
                    }
                    if (entries.length > 0) {
                      entries.push({ type: "separator", id: "sep-del" });
                    }
                    entries.push({
                      type: "item",
                      id: "delete",
                      label: t("common.delete"),
                      icon: "x",
                      destructive: true,
                      onSelect: () => void props.ctrl.handleDeleteOverride(item.id),
                    });
                    return entries;
                  };

                  return (
                    <View>
                      <If when={idx() > 0}>
                        <Divider />
                      </If>
                      <View class="px-4 py-3 flex-row items-center justify-between gap-3">
                        <View class="flex-1 min-w-0 gap-0.5">
                          <Text class="line-clamp-1 text-[13px] font-semibold text-foreground">
                            {o().name}
                          </Text>
                          <Text class="line-clamp-1 text-xs text-muted-foreground">
                            {o().description || t("dashboard.customOverrideDesc")}
                          </Text>
                        </View>
                        <View class="flex-row items-center gap-2">
                          <ActionButton
                            label={t("common.editYaml")}
                            size="sm"
                            onPress={() =>
                              void props.ctrl.openEditor("override", o().id, o().name)
                            }
                          />
                          <ToggleSwitch
                            checked={o().enabled}
                            accessibilityLabel={o().name}
                            onChange={(checked) =>
                              void props.ctrl.handleToggleOverride(o().id, checked)
                            }
                          />
                          <DropdownMenu
                            items={overrideMenuItems}
                            trigger={
                              <IconButton
                                icon="ellipsis"
                                accessibilityLabel={t("profiles.moreActions")}
                              />
                            }
                          />
                        </View>
                      </View>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
        </Card>
      </If>
    </View>
  );
}
