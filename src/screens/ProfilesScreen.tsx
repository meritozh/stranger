import { computed, keyboardFrame, platform, safeAreaInsets, Scroll, signal, Text, View } from "nsh";
import type { EditorRef } from "nsh/base";
import { t } from "nsh/i18n";
import { api, formatBytes, formatExpireDate, formatTimeAgo } from "../api/native";
import {
  activeProfileId,
  customNodes,
  overrides,
  profiles,
  refreshMergePlan,
  refreshProxies,
  refreshRules,
  showToast,
} from "../store/appStore";
import { MergePlanPanel } from "./MergePlanPanel";
import {
  ActionButton,
  animateLayout,
  Card,
  CodeEditor,
  Divider,
  EmptyState,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  ModalDialog,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
  ToggleSwitch,
} from "../ui";

type SubTab = "profiles" | "nodes" | "overrides" | "compose";

export function ProfilesScreen() {
  const insets = safeAreaInsets();
  const subTab = signal<SubTab>("profiles");
  const busy = signal<string | null>(null);

  const showUrlModal = signal(false);
  const urlInput = signal("");
  const nameInput = signal("");

  const showNodeModal = signal(false);
  const nodeUriInput = signal("");

  const showCreateModal = signal<"profile" | "override" | null>(null);
  const createName = signal("");
  const createDesc = signal("");
  const createYaml = signal("");

  const editorTarget = signal<{
    kind: "profile" | "override" | "preview";
    id: string;
    title: string;
    readonly?: boolean;
  } | null>(null);
  const editorText = signal("");
  const editorSearch = signal("");
  const editorSoftWrap = signal(false);
  let editorHandle: EditorRef | null = null;

  const editorLineCount = computed(() => {
    const txt = editorText();
    if (!txt) return 0;
    return txt.split("\n").length;
  });

  const handleImportUrl = async () => {
    const url = urlInput().trim();
    if (!url) {
      showToast(t("toast.enterSubUrl"), "error");
      return;
    }
    busy.set("import-url");
    try {
      const res = await api.importProfileUrl(url, nameInput().trim() || undefined);
      animateLayout("ease");
      profiles.set(res.profiles);
      activeProfileId.set(res.activeProfileId);
      showUrlModal.set(false);
      urlInput.set("");
      nameInput.set("");
      showToast(t("toast.subImported"), "success");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleCreateSubmit = async () => {
    const kind = showCreateModal();
    if (!kind) return;
    busy.set("create");
    try {
      if (kind === "profile") {
        const res = await api.importProfileLocal(
          createName().trim() || t("profiles.defaultLocalName"),
          createYaml(),
        );
        animateLayout("ease");
        profiles.set(res.profiles);
        activeProfileId.set(res.activeProfileId);
        showToast(t("toast.localProfileCreated"), "success");
      } else {
        const res = await api.createOverride(
          createName().trim() || t("profiles.defaultOverrideName"),
          createDesc().trim(),
          createYaml(),
        );
        animateLayout("ease");
        overrides.set(res.overrides);
        showToast(t("toast.overrideCreated"), "success");
      }
      showCreateModal.set(null);
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleActivateProfile = async (id: string) => {
    busy.set(`act:${id}`);
    try {
      const res = await api.activateProfile(id);
      profiles.set(res.profiles);
      activeProfileId.set(res.activeProfileId);
      showToast(t("toast.profileActivated"), "success");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleUpdateProfile = async (id: string) => {
    busy.set(`upd:${id}`);
    try {
      const res = await api.updateProfile(id);
      profiles.set(res.profiles);
      showToast(t("toast.profileUpdated"), "success");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleDeleteProfile = async (id: string) => {
    try {
      const res = await api.deleteProfile(id);
      animateLayout("ease");
      profiles.set(res.profiles);
      activeProfileId.set(res.activeProfileId);
      showToast(t("toast.profileDeleted"), "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const openEditor = async (kind: "profile" | "override", id: string, title: string) => {
    try {
      const res =
        kind === "profile"
          ? await api.getProfileContent(id)
          : await api.getOverrideContent(id);
      editorText.set(res.content);
      editorSearch.set("");
      editorTarget.set({ kind, id, title });
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const openMergedPreview = async () => {
    try {
      const preview = await api.previewMergedConfig();
      editorText.set(preview.yaml);
      editorSearch.set("");
      editorTarget.set({
        kind: "preview",
        id: "runtime",
        title: t("profiles.mergedTitle", {
          nodes: preview.nodeCount,
          rules: preview.ruleCount,
        }),
        readonly: true,
      });
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const saveEditor = async () => {
    const target = editorTarget();
    if (!target || target.readonly) return;
    busy.set("save-yaml");
    try {
      if (target.kind === "profile") {
        const res = await api.saveProfileContent(target.id, editorText());
        profiles.set(res.profiles);
      } else {
        const res = await api.saveOverrideContent(target.id, editorText());
        overrides.set(res.overrides);
      }
      editorTarget.set(null);
      showToast(t("toast.yamlSaved"), "success");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleToggleOverride = async (id: string, enabled: boolean) => {
    try {
      const res = await api.toggleOverride(id, enabled);
      overrides.set(res.overrides);
      showToast(enabled ? t("toast.overrideEnabled") : t("toast.overrideDisabled"), "success");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleMoveOverride = async (id: string, direction: "up" | "down") => {
    try {
      const res = await api.moveOverride(id, direction);
      animateLayout("ease");
      overrides.set(res.overrides);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleToggleMerge = async (id: string, enabled: boolean) => {
    try {
      const res = await api.toggleProfileMerge(id, enabled);
      profiles.set(res.profiles);
      showToast(
        enabled ? t("customNodes.mergeEnabledToast") : t("customNodes.mergeDisabledToast"),
        "success",
      );
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleImportNodeUri = async () => {
    const uri = nodeUriInput().trim();
    if (!uri) return;
    busy.set("import-node");
    try {
      const res = await api.importCustomNodeUri(uri);
      animateLayout("ease");
      customNodes.set(res.nodes);
      nodeUriInput.set("");
      showNodeModal.set(false);
      showToast(t("customNodes.addedToast", { count: res.added }), "success");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleToggleCustomNode = async (id: string, enabled: boolean) => {
    try {
      const res = await api.toggleCustomNode(id, enabled);
      customNodes.set(res.nodes);
      showToast(
        enabled ? t("customNodes.enabledToast") : t("customNodes.disabledToast"),
        "success",
      );
      await refreshProxies();
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleDeleteCustomNode = async (id: string) => {
    try {
      const res = await api.deleteCustomNode(id);
      animateLayout("ease");
      customNodes.set(res.nodes);
      showToast(t("customNodes.deletedToast"), "info");
      await refreshProxies();
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleDeleteOverride = async (id: string) => {
    try {
      const res = await api.deleteOverride(id);
      animateLayout("ease");
      overrides.set(res.overrides);
      showToast(t("toast.overrideDeleted"), "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return (
    <View class="flex-1 min-h-0">
      <If
        when={editorTarget()}
        else={
          <Scroll
            class="flex-1"
            keyboardDismissMode="on-drag"
            contentClass={`${platform.desktop ? "px-6 pb-10" : "px-4"} pt-2 gap-4`}
            contentStyle={
              platform.desktop
                ? undefined
                : { paddingBottom: mobileScrollBottomPadding(insets().bottom) }
            }
            scrollbarInset={
              platform.desktop ? undefined : { bottom: mobileScrollbarBottomInset(insets().bottom) }
            }
          >
            <Card class="p-3.5">
              <If
                when={platform.desktop}
                else={
                  <View class="gap-3">
                    <SegmentedControl<SubTab>
                      compact
                      fullWidth
                      options={[
                        { value: "profiles", label: t("profiles.mobileTabProfiles") },
                        { value: "nodes", label: t("profiles.mobileTabNodes") },
                        { value: "overrides", label: t("profiles.mobileTabOverrides") },
                        { value: "compose", label: t("profiles.mobileTabCompose") },
                      ]}
                      value={subTab}
                      onChange={(v) => {
                        subTab.set(v);
                        if (v === "compose") void refreshMergePlan();
                      }}
                    />
                    <If when={subTab() !== "compose"}>
                      <View class="flex-row items-center gap-2 flex-wrap">
                        <If when={subTab() === "profiles"}>
                          <ActionButton
                            label={t("profiles.importSub")}
                            icon="plus"
                            variant="primary"
                            size="sm"
                            onPress={() => showUrlModal.set(true)}
                          />
                          <ActionButton
                            label={t("profiles.newLocalYaml")}
                            size="sm"
                            onPress={() => {
                              createName.set("");
                              createDesc.set("");
                              createYaml.set(
                                "proxies: []\nproxy-groups:\n  - name: PROXY\n    type: select\n    proxies:\n      - DIRECT\nrules:\n  - MATCH,PROXY\n",
                              );
                              showCreateModal.set("profile");
                            }}
                          />
                        </If>
                        <If when={subTab() === "nodes"}>
                          <ActionButton
                            label={t("customNodes.importUri")}
                            icon="plus"
                            variant="primary"
                            size="sm"
                            onPress={() => showNodeModal.set(true)}
                          />
                        </If>
                        <If when={subTab() === "overrides"}>
                          <ActionButton
                            label={t("profiles.newOverride")}
                            icon="plus"
                            variant="primary"
                            size="sm"
                            onPress={() => {
                              createName.set("");
                              createDesc.set("");
                              createYaml.set(
                                "prepend-rules:\n  - DOMAIN-SUFFIX,example.com,PROXY\n",
                              );
                              showCreateModal.set("override");
                            }}
                          />
                        </If>
                        <ActionButton
                          label={t("profiles.previewMerged")}
                          size="sm"
                          onPress={() => void openMergedPreview()}
                        />
                      </View>
                    </If>
                  </View>
                }
              >
                <View class="flex-row items-center justify-between flex-wrap gap-3">
                  <SegmentedControl<SubTab>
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
                    value={subTab}
                    onChange={(v) => {
                      subTab.set(v);
                      if (v === "compose") void refreshMergePlan();
                    }}
                  />
                  <View class="flex-row items-center gap-2 flex-wrap">
                    <If when={subTab() === "profiles"}>
                      <ActionButton
                        label={t("profiles.importSub")}
                        icon="plus"
                        variant="primary"
                        size="sm"
                        onPress={() => showUrlModal.set(true)}
                      />
                      <ActionButton
                        label={t("profiles.newLocalYaml")}
                        size="sm"
                        onPress={() => {
                          createName.set("");
                          createDesc.set("");
                          createYaml.set(
                            "proxies: []\nproxy-groups:\n  - name: PROXY\n    type: select\n    proxies:\n      - DIRECT\nrules:\n  - MATCH,PROXY\n",
                          );
                          showCreateModal.set("profile");
                        }}
                      />
                    </If>
                    <If when={subTab() === "nodes"}>
                      <ActionButton
                        label={t("customNodes.importUri")}
                        icon="plus"
                        variant="primary"
                        size="sm"
                        onPress={() => showNodeModal.set(true)}
                      />
                    </If>
                    <If when={subTab() === "overrides"}>
                      <ActionButton
                        label={t("profiles.newOverride")}
                        icon="plus"
                        variant="primary"
                        size="sm"
                        onPress={() => {
                          createName.set("");
                          createDesc.set("");
                          createYaml.set(
                            "prepend-rules:\n  - DOMAIN-SUFFIX,example.com,PROXY\n",
                          );
                          showCreateModal.set("override");
                        }}
                      />
                    </If>
                    <If when={subTab() !== "compose"}>
                      <ActionButton
                        label={t("profiles.previewMerged")}
                        size="sm"
                        onPress={() => void openMergedPreview()}
                      />
                    </If>
                  </View>
                </View>
              </If>
            </Card>

            <If when={subTab() === "profiles"}>
              <If
                when={profiles().length > 0}
                else={
                  <EmptyState
                    icon="layers"
                    title={t("profiles.emptyTitle")}
                    description={t("profiles.emptyDesc")}
                    actionLabel={t("profiles.importAction")}
                    onAction={() => showUrlModal.set(true)}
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
                        return Math.min(100, Math.round(((s.upload + s.download) / s.total) * 100));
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
                              {(info) => (
                                <View class="gap-1.5">
                                  <View class="flex-row items-center justify-between">
                                    <Text class="text-xs text-foreground tabular-nums">
                                      {t("dashboard.subUsage", {
                                        used: formatBytes(info().upload + info().download),
                                        total: formatBytes(info().total),
                                      })}
                                    </Text>
                                    <Text class="text-xs text-muted-foreground">
                                      {t("dashboard.expireAt", {
                                        date: formatExpireDate(info().expire),
                                      })}
                                    </Text>
                                  </View>
                                  <ProgressBar value={pct()} />
                                </View>
                              )}
                            </If>

                            <Divider />

                            <View class="flex-row items-center gap-2 flex-wrap">
                              <If when={!isActive()}>
                                <ActionButton
                                  label={t("common.enable")}
                                  variant="primary"
                                  size="sm"
                                  busy={busy() === `act:${p().id}`}
                                  onPress={() => void handleActivateProfile(p().id)}
                                />
                                <ActionButton
                                  label={
                                    p().mergeNodes
                                      ? t("customNodes.mergeBadge")
                                      : t("customNodes.mergeToggle")
                                  }
                                  size="sm"
                                  onPress={() =>
                                    void handleToggleMerge(p().id, !Boolean(p().mergeNodes))
                                  }
                                />
                              </If>
                              <If when={p().kind === "remote"}>
                                <ActionButton
                                  label={t("profiles.updateSub")}
                                  icon="refresh"
                                  size="sm"
                                  busy={busy() === `upd:${p().id}`}
                                  onPress={() => void handleUpdateProfile(p().id)}
                                />
                              </If>
                              <ActionButton
                                label={t("common.editYaml")}
                                size="sm"
                                onPress={() => void openEditor("profile", p().id, p().name)}
                              />
                              <If when={profiles().length > 1}>
                                <ActionButton
                                  label={t("common.delete")}
                                  variant="danger"
                                  size="sm"
                                  onPress={() => void handleDeleteProfile(p().id)}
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

            <If when={subTab() === "nodes"}>
              <Card class="p-3.5">
                <Text class="text-xs text-muted-foreground">
                  {t("customNodes.hint")}
                </Text>
              </Card>

              <If
                when={customNodes().length > 0}
                else={
                  <EmptyState
                    icon="network"
                    title={t("customNodes.emptyTitle")}
                    description={t("customNodes.emptyDesc")}
                    actionLabel={t("customNodes.importUri")}
                    onAction={() => showNodeModal.set(true)}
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
                              onChange={(checked) => void handleToggleCustomNode(n().id, checked)}
                            />
                          </View>
                          <Divider />
                          <View class="flex-row items-center gap-2">
                            <ActionButton
                              label={t("common.delete")}
                              variant="danger"
                              size="sm"
                              onPress={() => void handleDeleteCustomNode(n().id)}
                            />
                          </View>
                        </View>
                      </Card>
                    )}
                  </Each>
                </View>
              </If>
            </If>

            <If when={subTab() === "overrides"}>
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
                            onChange={(checked) => void handleToggleOverride(o().id, checked)}
                          />
                        </View>
                        <Divider />
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <ActionButton
                            label={t("common.editYaml")}
                            size="sm"
                            onPress={() => void openEditor("override", o().id, o().name)}
                          />
                          <If when={idx() > 0}>
                            <ActionButton
                              label={t("common.moveUp")}
                              size="sm"
                              onPress={() => void handleMoveOverride(o().id, "up")}
                            />
                          </If>
                          <If when={idx() + 1 < overrides().length}>
                            <ActionButton
                              label={t("common.moveDown")}
                              size="sm"
                              onPress={() => void handleMoveOverride(o().id, "down")}
                            />
                          </If>
                          <ActionButton
                            label={t("common.delete")}
                            variant="danger"
                            size="sm"
                            onPress={() => void handleDeleteOverride(o().id)}
                          />
                        </View>
                      </View>
                    </Card>
                  )}
                </Each>
              </View>
            </If>

            {/* Section-Based Merge Plan Composition Tab */}
            <If when={subTab() === "compose"}>
              <MergePlanPanel
                onPreviewMerged={() => void openMergedPreview()}
                onJumpOverrides={() => subTab.set("overrides")}
              />
            </If>
          </Scroll>
        }
      >
        {(target) => (
          <View
            class={`flex-1 min-h-0 ${platform.desktop ? "px-6 pt-1 pb-5" : "px-4 pt-1"} gap-3`}
            style={
              platform.desktop
                ? undefined
                : {
                    paddingBottom: Math.max(
                      mobileScrollBottomPadding(insets().bottom),
                      keyboardFrame().height + 12,
                    ),
                  }
            }
          >
            <Card class="p-3 gap-2.5">
              <If
                when={platform.desktop}
                else={
                  <View class="gap-2.5">
                    <View class="flex-row items-center justify-between gap-2">
                      <ActionButton
                        label={t("common.backToList")}
                        size="sm"
                        onPress={() => editorTarget.set(null)}
                      />
                      <Text class="flex-1 min-w-0 line-clamp-1 text-[14px] font-semibold text-foreground">
                        {target().title}
                      </Text>
                      <If when={!target().readonly}>
                        <ActionButton
                          label={t("common.save")}
                          variant="primary"
                          size="sm"
                          busy={busy() === "save-yaml"}
                          onPress={() => void saveEditor()}
                        />
                      </If>
                    </View>

                    <View class="flex-row items-center gap-2">
                      <TextField
                        search
                        returnKeyType="search"
                        value={editorSearch()}
                        onChange={(v) => editorSearch.set(v)}
                        placeholder={t("profiles.findPlaceholder")}
                        class="flex-1 min-w-0"
                      />
                      <ActionButton
                        label={editorSoftWrap() ? t("profiles.wrapOn") : t("profiles.wrapOff")}
                        size="sm"
                        onPress={() => editorSoftWrap.update((v) => !v)}
                      />
                    </View>

                    <View class="flex-row items-center justify-between gap-2 flex-wrap">
                      <StatusPill
                        label={
                          target().readonly
                            ? t("profiles.readonlyPreview")
                            : t("profiles.yamlLines", { lines: editorLineCount() })
                        }
                        tone={target().readonly ? "neutral" : "primary"}
                      />
                      <If when={editorSearch().trim().length > 0}>
                        <View class="flex-row items-center gap-2">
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
                        </View>
                      </If>
                    </View>
                  </View>
                }
              >
                <View class="gap-2.5">
                  <View class="flex-row items-center justify-between gap-3 flex-wrap">
                    <View class="flex-row items-center gap-2.5 flex-1 min-w-[200px]">
                      <ActionButton
                        label={t("common.backToList")}
                        size="sm"
                        onPress={() => editorTarget.set(null)}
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
                                : t("profiles.yamlLines", { lines: editorLineCount() })
                            }
                            tone={target().readonly ? "neutral" : "primary"}
                          />
                        </View>
                      </View>
                    </View>

                    <View class="flex-row items-center gap-2">
                      <ActionButton
                        label={editorSoftWrap() ? t("profiles.wrapOn") : t("profiles.wrapOff")}
                        size="sm"
                        onPress={() => editorSoftWrap.update((v) => !v)}
                      />
                      <If when={!target().readonly}>
                        <ActionButton
                          label={t("profiles.saveAndReload")}
                          variant="primary"
                          size="sm"
                          busy={busy() === "save-yaml"}
                          onPress={() => void saveEditor()}
                        />
                      </If>
                    </View>
                  </View>

                  <View class="flex-row items-center gap-2">
                    <TextField
                      search
                      value={editorSearch()}
                      onChange={(v) => editorSearch.set(v)}
                      placeholder={t("profiles.findPlaceholder")}
                      class="flex-1"
                    />
                    <If when={editorSearch().trim().length > 0}>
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
                </View>
              </If>
            </Card>

            <CodeEditor
              value={editorText()}
              onChange={(v) => editorText.set(v)}
              language="yaml"
              readOnly={target().readonly}
              softWrap={editorSoftWrap()}
              searchQuery={editorSearch()}
              editorRef={(r) => (editorHandle = r)}
              class="flex-1 min-h-0"
            />
          </View>
        )}
      </If>

      <ModalDialog
        open={showUrlModal()}
        onClose={() => showUrlModal.set(false)}
        accessibilityLabel={t("profiles.importModalTitle")}
      >
        <SectionHeader
          title={t("profiles.importModalTitle")}
          subtitle={t("profiles.importModalSub")}
        />
        <If
          when={platform.desktop}
          else={
            <Scroll
              class="flex-1 min-h-0"
              keyboardDismissMode="on-drag"
              contentClass="gap-3 pb-[env(keyboard-inset-height)]"
            >
              <TextField
                label={t("profiles.subUrlLabel")}
                value={urlInput()}
                onChange={(v) => urlInput.set(v)}
                placeholder={t("profiles.subUrlPlaceholder")}
                keyboardType="url"
                returnKeyType="next"
              />
              <TextField
                label={t("profiles.remarkLabel")}
                value={nameInput()}
                onChange={(v) => nameInput.set(v)}
                placeholder={t("profiles.remarkPlaceholder")}
                returnKeyType="done"
                onSubmit={() => void handleImportUrl()}
              />
            </Scroll>
          }
        >
          <View class="gap-3">
            <TextField
              label={t("profiles.subUrlLabel")}
              value={urlInput()}
              onChange={(v) => urlInput.set(v)}
              placeholder={t("profiles.subUrlPlaceholder")}
            />
            <TextField
              label={t("profiles.remarkLabel")}
              value={nameInput()}
              onChange={(v) => nameInput.set(v)}
              placeholder={t("profiles.remarkPlaceholder")}
            />
          </View>
        </If>
        <If
          when={platform.desktop}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => showUrlModal.set(false)}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("profiles.importAndActivate")}
                  variant="primary"
                  busy={busy() === "import-url"}
                  onPress={() => void handleImportUrl()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton label={t("common.cancel")} onPress={() => showUrlModal.set(false)} />
            <ActionButton
              label={t("profiles.importAndActivate")}
              variant="primary"
              busy={busy() === "import-url"}
              onPress={() => void handleImportUrl()}
            />
          </View>
        </If>
      </ModalDialog>

      <ModalDialog
        open={showNodeModal()}
        onClose={() => showNodeModal.set(false)}
        maxWidthClass="max-w-xl"
        accessibilityLabel={t("customNodes.modalTitle")}
      >
        <SectionHeader
          title={t("customNodes.modalTitle")}
          subtitle={t("customNodes.modalSub")}
        />
        <If
          when={platform.desktop}
          else={
            <Scroll
              class="flex-1 min-h-0"
              keyboardDismissMode="on-drag"
              contentClass="gap-3 pb-[env(keyboard-inset-height)]"
            >
              <CodeEditor
                value={nodeUriInput()}
                onChange={(v) => nodeUriInput.set(v)}
                language="yaml"
                class="h-44"
              />
              <Text class="text-[11px] text-muted-foreground">
                {t("customNodes.modalPlaceholder")}
              </Text>
            </Scroll>
          }
        >
          <View class="gap-3">
            <CodeEditor
              value={nodeUriInput()}
              onChange={(v) => nodeUriInput.set(v)}
              language="yaml"
              class="h-44"
            />
            <Text class="text-[11px] text-muted-foreground">
              {t("customNodes.modalPlaceholder")}
            </Text>
          </View>
        </If>
        <If
          when={platform.desktop}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => showNodeModal.set(false)}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("customNodes.importBtn")}
                  variant="primary"
                  busy={busy() === "import-node"}
                  onPress={() => void handleImportNodeUri()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton label={t("common.cancel")} onPress={() => showNodeModal.set(false)} />
            <ActionButton
              label={t("customNodes.importBtn")}
              variant="primary"
              busy={busy() === "import-node"}
              onPress={() => void handleImportNodeUri()}
            />
          </View>
        </If>
      </ModalDialog>

      <ModalDialog
        open={showCreateModal() !== null}
        onClose={() => showCreateModal.set(null)}
        maxWidthClass="max-w-2xl"
        accessibilityLabel={t("profiles.createProfileTitle")}
      >
        <SectionHeader
          title={
            showCreateModal() === "override"
              ? t("profiles.createOverrideTitle")
              : t("profiles.createProfileTitle")
          }
        />
        <If
          when={platform.desktop}
          else={
            <Scroll
              class="flex-1 min-h-0"
              keyboardDismissMode="on-drag"
              contentClass="gap-3 pb-[env(keyboard-inset-height)]"
            >
              <TextField
                label={t("profiles.nameLabel")}
                value={createName()}
                onChange={(v) => createName.set(v)}
                placeholder={t("profiles.namePlaceholder")}
              />
              <If when={showCreateModal() === "override"}>
                <TextField
                  label={t("profiles.descLabel")}
                  value={createDesc()}
                  onChange={(v) => createDesc.set(v)}
                  placeholder={t("profiles.descPlaceholder")}
                />
              </If>
              <CodeEditor
                value={createYaml()}
                onChange={(v) => createYaml.set(v)}
                language="yaml"
                class="h-56"
              />
            </Scroll>
          }
        >
          <View class="gap-3">
            <TextField
              label={t("profiles.nameLabel")}
              value={createName()}
              onChange={(v) => createName.set(v)}
              placeholder={t("profiles.namePlaceholder")}
            />
            <If when={showCreateModal() === "override"}>
              <TextField
                label={t("profiles.descLabel")}
                value={createDesc()}
                onChange={(v) => createDesc.set(v)}
                placeholder={t("profiles.descPlaceholder")}
              />
            </If>
            <CodeEditor
              value={createYaml()}
              onChange={(v) => createYaml.set(v)}
              language="yaml"
              class="h-64"
            />
          </View>
        </If>
        <If
          when={platform.desktop}
          else={
            <View class="flex-row items-center gap-2 pt-1">
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.cancel")}
                  onPress={() => showCreateModal.set(null)}
                />
              </View>
              <View class="flex-1">
                <ActionButton
                  fullWidth
                  label={t("common.save")}
                  variant="primary"
                  busy={busy() === "create"}
                  onPress={() => void handleCreateSubmit()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end gap-2">
            <ActionButton label={t("common.cancel")} onPress={() => showCreateModal.set(null)} />
            <ActionButton
              label={t("common.save")}
              variant="primary"
              busy={busy() === "create"}
              onPress={() => void handleCreateSubmit()}
            />
          </View>
        </If>
      </ModalDialog>
    </View>
  );
}