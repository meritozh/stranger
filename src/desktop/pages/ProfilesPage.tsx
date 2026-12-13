import { Scroll, Text, View } from "nsh";
import type { EditorRef } from "nsh/base";
import { t } from "nsh/i18n";
import { formatTimeAgo } from "../../api/native";
import { MergePlanSections } from "../../components/MergePlanSections";
import { ProfileModals } from "../../components/ProfileModals";
import { SubscriptionUsageBar } from "../../components/SubscriptionUsageBar";
import {
  createProfilesController,
  type ProfilesSubTab,
} from "../../features/profiles";
import {
  activeProfileId,
  customNodes,
  overrides,
  profiles,
  refreshMergePlan,
} from "../../store/appStore";
import {
  ActionButton,
  Card,
  CodeEditor,
  Divider,
  EmptyState,
  SegmentedControl,
  StatusPill,
  TextField,
  ToggleSwitch,
} from "../../ui";

export function ProfilesPage() {
  const ctrl = createProfilesController();
  let editorHandle: EditorRef | null = null;

  return (
    <View class="flex-1 min-h-0">
      <If
        when={ctrl.editorTarget()}
        else={
          <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
            <Card class="p-3.5">
              <View class="flex-row items-center justify-between flex-wrap gap-3">
                <SegmentedControl<ProfilesSubTab>
                  options={[
                    {
                      value: "profiles",
                      label: t("profiles.tabProfiles", { count: profiles().length }),
                    },
                    {
                      value: "nodes",
                      label: t("customNodes.tabNodes", { count: customNodes().length }),
                    },
                    {
                      value: "overrides",
                      label: t("profiles.tabOverrides", {
                        enabled: overrides().filter((o) => o.enabled).length,
                        total: overrides().length,
                      }),
                    },
                    {
                      value: "compose",
                      label: t("mergePlan.tabCompose"),
                    },
                  ]}
                  value={ctrl.subTab}
                  onChange={(v) => {
                    ctrl.subTab.set(v);
                    if (v === "compose") void refreshMergePlan();
                  }}
                />
                <View class="flex-row items-center gap-2 flex-wrap">
                  <If when={ctrl.subTab() === "profiles"}>
                    <ActionButton
                      label={t("profiles.importSub")}
                      icon="plus"
                      variant="primary"
                      size="sm"
                      onPress={() => ctrl.showUrlModal.set(true)}
                    />
                    <ActionButton
                      label={t("profiles.newLocalYaml")}
                      size="sm"
                      onPress={() => {
                        ctrl.createName.set("");
                        ctrl.createDesc.set("");
                        ctrl.createYaml.set(
                          "proxies: []\nproxy-groups:\n  - name: PROXY\n    type: select\n    proxies:\n      - DIRECT\nrules:\n  - MATCH,PROXY\n",
                        );
                        ctrl.showCreateModal.set("profile");
                      }}
                    />
                  </If>
                  <If when={ctrl.subTab() === "nodes"}>
                    <ActionButton
                      label={t("customNodes.importUri")}
                      icon="plus"
                      variant="primary"
                      size="sm"
                      onPress={() => ctrl.showNodeModal.set(true)}
                    />
                  </If>
                  <If when={ctrl.subTab() === "overrides"}>
                    <ActionButton
                      label={t("profiles.newOverride")}
                      icon="plus"
                      variant="primary"
                      size="sm"
                      onPress={() => {
                        ctrl.createName.set("");
                        ctrl.createDesc.set("");
                        ctrl.createYaml.set(
                          "prepend-rules:\n  - DOMAIN-SUFFIX,example.com,PROXY\n",
                        );
                        ctrl.showCreateModal.set("override");
                      }}
                    />
                  </If>
                  <If when={ctrl.subTab() !== "compose"}>
                    <ActionButton
                      label={t("profiles.previewMerged")}
                      size="sm"
                      onPress={() => void ctrl.openMergedPreview()}
                    />
                  </If>
                </View>
              </View>
            </Card>

            <If when={ctrl.subTab() === "profiles"}>
              <If
                when={profiles().length > 0}
                else={
                  <EmptyState
                    icon="layers"
                    title={t("profiles.emptyTitle")}
                    description={t("profiles.emptyDesc")}
                    actionLabel={t("profiles.importAction")}
                    onAction={() => ctrl.showUrlModal.set(true)}
                  />
                }
              >
                <View class="gap-3">
                  <Each of={profiles()} key={(p) => p.id}>
                    {(p) => {
                      const isActive = () => activeProfileId() === p().id;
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
                        <Card class={isActive() ? "border-primary/35 bg-surface-elevated" : ""}>
                          <View class="gap-3">
                            <View class="gap-1">
                              <View class="flex-row items-center gap-2 flex-wrap">
                                <Text class="text-[15px] font-semibold text-foreground">
                                  {p().name}
                                </Text>
                                <If when={isActive()}>
                                  <StatusPill label={t("status.inUse")} tone="success" />
                                </If>
                                <If when={!isActive() && p().mergeNodes}>
                                  <StatusPill label={t("customNodes.mergeBadge")} tone="primary" />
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
                              <If when={!isActive()}>
                                <ActionButton
                                  label={t("common.enable")}
                                  variant="primary"
                                  size="sm"
                                  busy={ctrl.busy() === `act:${p().id}`}
                                  onPress={() => void ctrl.handleActivateProfile(p().id)}
                                />
                                <ActionButton
                                  label={
                                    p().mergeNodes
                                      ? t("customNodes.mergeBadge")
                                      : t("customNodes.mergeToggle")
                                  }
                                  size="sm"
                                  onPress={() =>
                                    void ctrl.handleToggleMerge(p().id, !Boolean(p().mergeNodes))
                                  }
                                />
                              </If>
                              <If when={p().kind === "remote"}>
                                <ActionButton
                                  label={t("profiles.updateSub")}
                                  icon="refresh"
                                  size="sm"
                                  busy={ctrl.busy() === `upd:${p().id}`}
                                  onPress={() => void ctrl.handleUpdateProfile(p().id)}
                                />
                              </If>
                              <ActionButton
                                label={t("common.editYaml")}
                                size="sm"
                                onPress={() => void ctrl.openEditor("profile", p().id, p().name)}
                              />
                              <If when={profiles().length > 1}>
                                <ActionButton
                                  label={t("common.delete")}
                                  variant="danger"
                                  size="sm"
                                  onPress={() => void ctrl.handleDeleteProfile(p().id)}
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

            <If when={ctrl.subTab() === "nodes"}>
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
                    onAction={() => ctrl.showNodeModal.set(true)}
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
                                void ctrl.handleToggleCustomNode(n().id, checked)
                              }
                            />
                          </View>
                          <Divider />
                          <View class="flex-row items-center gap-2">
                            <ActionButton
                              label={t("common.delete")}
                              variant="danger"
                              size="sm"
                              onPress={() => void ctrl.handleDeleteCustomNode(n().id)}
                            />
                          </View>
                        </View>
                      </Card>
                    )}
                  </Each>
                </View>
              </If>
            </If>

            <If when={ctrl.subTab() === "overrides"}>
              <Card class="p-3.5">
                <Text class="text-xs text-muted-foreground">
                  {t("profiles.overridesHint")}
                </Text>
              </Card>

              <View class="gap-3">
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
                            onChange={(checked) => void ctrl.handleToggleOverride(o().id, checked)}
                          />
                        </View>
                        <Divider />
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <ActionButton
                            label={t("common.editYaml")}
                            size="sm"
                            onPress={() => void ctrl.openEditor("override", o().id, o().name)}
                          />
                          <If when={idx() > 0}>
                            <ActionButton
                              label={t("common.moveUp")}
                              size="sm"
                              onPress={() => void ctrl.handleMoveOverride(o().id, "up")}
                            />
                          </If>
                          <If when={idx() + 1 < overrides().length}>
                            <ActionButton
                              label={t("common.moveDown")}
                              size="sm"
                              onPress={() => void ctrl.handleMoveOverride(o().id, "down")}
                            />
                          </If>
                          <ActionButton
                            label={t("common.delete")}
                            variant="danger"
                            size="sm"
                            onPress={() => void ctrl.handleDeleteOverride(o().id)}
                          />
                        </View>
                      </View>
                    </Card>
                  )}
                </Each>
              </View>
            </If>

            <If when={ctrl.subTab() === "compose"}>
              <MergePlanSections
                layout="desktop"
                onPreviewMerged={() => void ctrl.openMergedPreview()}
                onJumpOverrides={() => ctrl.subTab.set("overrides")}
              />
            </If>
          </Scroll>
        }
      >
        {(target) => (
          <View class="flex-1 min-h-0 px-6 pt-1 pb-5 gap-3">
            <Card class="p-3 gap-2.5">
              <View class="flex-row items-center justify-between gap-3 flex-wrap">
                <View class="flex-row items-center gap-2.5 flex-1 min-w-[200px]">
                  <ActionButton
                    label={t("common.backToList")}
                    size="sm"
                    onPress={ctrl.closeEditor}
                  />
                  <View class="flex-1 gap-0.5">
                    <View class="flex-row items-center gap-2">
                      <Text class="line-clamp-1 text-[14px] font-semibold text-foreground">
                        {target().title}
                      </Text>
                      <StatusPill
                        label={
                          target().readonly
                            ? t("profiles.readonlyPreview")
                            : t("profiles.yamlLines", { lines: ctrl.editorLineCount() })
                        }
                        tone={target().readonly ? "neutral" : "primary"}
                      />
                    </View>
                  </View>
                </View>

                <View class="flex-row items-center gap-2">
                  <ActionButton
                    label={
                      ctrl.editorSoftWrap() ? t("profiles.wrapOn") : t("profiles.wrapOff")
                    }
                    size="sm"
                    onPress={() => ctrl.editorSoftWrap.update((v) => !v)}
                  />
                  <If when={!target().readonly}>
                    <ActionButton
                      label={t("profiles.saveAndReload")}
                      variant="primary"
                      size="sm"
                      busy={ctrl.busy() === "save-yaml"}
                      onPress={() => void ctrl.saveEditor()}
                    />
                  </If>
                </View>
              </View>

              <View class="flex-row items-center gap-2">
                <TextField
                  search
                  value={ctrl.editorSearch()}
                  onChange={(v) => ctrl.editorSearch.set(v)}
                  placeholder={t("profiles.findPlaceholder")}
                  class="flex-1"
                />
                <If when={ctrl.editorSearch().trim().length > 0}>
                  <ActionButton
                    label={t("profiles.findPrev")}
                    size="sm"
                    onPress={() => editorHandle?.run("findPrevious")}
                  />
                  <ActionButton
                    label={t("profiles.findNext")}
                    size="sm"
                    onPress={() => editorHandle?.run("findNext")}
                  />
                </If>
              </View>
            </Card>

            <CodeEditor
              value={ctrl.editorText()}
              onChange={(v) => ctrl.editorText.set(v)}
              language="yaml"
              readOnly={target().readonly}
              softWrap={ctrl.editorSoftWrap()}
              searchQuery={ctrl.editorSearch()}
              editorRef={(r) => (editorHandle = r)}
              class="flex-1 min-h-0"
            />
          </View>
        )}
      </If>

      <ProfileModals ctrl={ctrl} layout="desktop" />
    </View>
  );
}
