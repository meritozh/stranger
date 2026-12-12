import { Scroll, signal, Text, View } from "nsh";
import { api, formatBytes, formatExpireDate, formatTimeAgo } from "../api/native";
import {
  activeProfileId,
  overrides,
  profiles,
  refreshProxies,
  refreshRules,
  showToast,
} from "../store/appStore";
import {
  ActionButton,
  animateLayout,
  Card,
  CodeArea,
  Divider,
  EmptyState,
  ModalDialog,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
  ToggleSwitch,
} from "../ui";

type SubTab = "profiles" | "overrides";

export function ProfilesScreen() {
  const subTab = signal<SubTab>("profiles");
  const busy = signal<string | null>(null);

  const showUrlModal = signal(false);
  const urlInput = signal("");
  const nameInput = signal("");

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

  const handleImportUrl = async () => {
    const url = urlInput().trim();
    if (!url) {
      showToast("请输入订阅链接", "error");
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
      showToast("订阅导入成功并已设为当前配置", "success");
      await Promise.all([refreshProxies(), refreshRules()]);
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
          createName().trim() || "本地配置",
          createYaml(),
        );
        animateLayout("ease");
        profiles.set(res.profiles);
        activeProfileId.set(res.activeProfileId);
        showToast("已创建本地配置", "success");
      } else {
        const res = await api.createOverride(
          createName().trim() || "自定义覆写",
          createDesc().trim(),
          createYaml(),
        );
        animateLayout("ease");
        overrides.set(res.overrides);
        showToast("已创建覆写规则并启用", "success");
      }
      showCreateModal.set(null);
      await Promise.all([refreshProxies(), refreshRules()]);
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
      showToast("已切换生效配置", "success");
      await Promise.all([refreshProxies(), refreshRules()]);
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
      showToast("订阅已更新", "success");
      await Promise.all([refreshProxies(), refreshRules()]);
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
      showToast("已删除配置", "info");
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
      editorTarget.set({ kind, id, title });
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const openMergedPreview = async () => {
    try {
      const preview = await api.previewMergedConfig();
      editorText.set(preview.yaml);
      editorTarget.set({
        kind: "preview",
        id: "runtime",
        title: `合并后运行配置 (${preview.nodeCount} 节点 · ${preview.ruleCount} 规则)`,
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
      showToast("YAML 已校验保存并热重载", "success");
      await Promise.all([refreshProxies(), refreshRules()]);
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
      showToast(enabled ? "覆写已启用" : "覆写已停用", "success");
      await Promise.all([refreshProxies(), refreshRules()]);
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

  const handleDeleteOverride = async (id: string) => {
    try {
      const res = await api.deleteOverride(id);
      animateLayout("ease");
      overrides.set(res.overrides);
      showToast("已删除覆写", "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return (
    <View class="flex-1">
      <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
        {/* Top Mode Switch & Actions */}
        <Card class="p-3.5 gap-3">
          <SegmentedControl<SubTab>
            options={[
              { value: "profiles", label: `配置文件 (${profiles().length})` },
              {
                value: "overrides",
                label: `覆写规则 (${overrides().filter((o) => o.enabled).length}/${overrides().length})`,
              },
            ]}
            value={subTab}
            onChange={(v) => subTab.set(v)}
          />
          <View class="flex-row items-center gap-2 flex-wrap">
            <If
              when={subTab() === "profiles"}
              else={
                <ActionButton
                  label="新建覆写"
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
              }
            >
              <ActionButton
                label="订阅链接导入"
                icon="plus"
                variant="primary"
                size="sm"
                onPress={() => showUrlModal.set(true)}
              />
              <ActionButton
                label="新建本地 YAML"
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
            <ActionButton
              label="预览最终合成 YAML"
              size="sm"
              onPress={() => void openMergedPreview()}
            />
          </View>
        </Card>

        {/* Profiles List */}
        <If when={subTab() === "profiles"}>
          <If
            when={profiles().length > 0}
            else={
              <EmptyState
                icon="layers"
                title="还没有配置文件"
                description="粘贴 Clash / Stash 订阅链接或新建本地 YAML 配置即可开始使用。"
                actionLabel="导入订阅"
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
                              <StatusPill label="使用中" tone="success" />
                            </If>
                            <StatusPill
                              label={p().kind === "remote" ? "远程订阅" : "本地配置"}
                              tone="neutral"
                            />
                          </View>
                          <Text class="text-xs text-muted-foreground">
                            {p().nodeCount} 节点 · {p().groupCount} 策略组 · {p().ruleCount} 规则 · 更新于 {formatTimeAgo(p().updatedAt)}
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
                                  已用 {formatBytes(info().upload + info().download)} / {formatBytes(info().total)}
                                </Text>
                                <Text class="text-xs text-muted-foreground">
                                  到期 {formatExpireDate(info().expire)}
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
                              label="启用"
                              variant="primary"
                              size="sm"
                              busy={busy() === `act:${p().id}`}
                              onPress={() => void handleActivateProfile(p().id)}
                            />
                          </If>
                          <If when={p().kind === "remote"}>
                            <ActionButton
                              label="更新订阅"
                              icon="refresh"
                              size="sm"
                              busy={busy() === `upd:${p().id}`}
                              onPress={() => void handleUpdateProfile(p().id)}
                            />
                          </If>
                          <ActionButton
                            label="编辑 YAML"
                            size="sm"
                            onPress={() => void openEditor("profile", p().id, p().name)}
                          />
                          <If when={profiles().length > 1}>
                            <ActionButton
                              label="删除"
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

        {/* Overrides List */}
        <If when={subTab() === "overrides"}>
          <Card class="p-3.5">
            <Text class="text-xs text-muted-foreground">
              覆写 (Overrides) 按从上到下的顺序叠加在当前配置文件之上，支持 prepend-rules / append-rules / dns / hosts / proxy-groups 等语法。远程订阅更新时不会覆盖您的自定义覆写。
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
                            <StatusPill label="已生效" tone="success" />
                          </If>
                        </View>
                        <Text class="text-xs text-muted-foreground">
                          {o().description || "自定义 YAML 覆写"}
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
                        label="编辑 YAML"
                        size="sm"
                        onPress={() => void openEditor("override", o().id, o().name)}
                      />
                      <If when={idx() > 0}>
                        <ActionButton
                          label="上移"
                          size="sm"
                          onPress={() => void handleMoveOverride(o().id, "up")}
                        />
                      </If>
                      <If when={idx() + 1 < overrides().length}>
                        <ActionButton
                          label="下移"
                          size="sm"
                          onPress={() => void handleMoveOverride(o().id, "down")}
                        />
                      </If>
                      <ActionButton
                        label="删除"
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
      </Scroll>

      {/* Import Subscription URL Dialog */}
      <ModalDialog
        open={showUrlModal()}
        onClose={() => showUrlModal.set(false)}
        accessibilityLabel="从 URL 导入订阅"
      >
        <SectionHeader title="从 URL 导入订阅" subtitle="兼容 Clash / Mihomo / Stash YAML 订阅链接" />
        <View class="gap-3">
          <TextField
            label="订阅链接 *"
            value={urlInput()}
            onChange={(v) => urlInput.set(v)}
            placeholder="https://example.com/subscribe?token=..."
          />
          <TextField
            label="备注名称（可选）"
            value={nameInput()}
            onChange={(v) => nameInput.set(v)}
            placeholder="自动识别或自定义名称"
          />
        </View>
        <View class="flex-row justify-end gap-2">
          <ActionButton label="取消" onPress={() => showUrlModal.set(false)} />
          <ActionButton
            label="导入并启用"
            variant="primary"
            busy={busy() === "import-url"}
            onPress={() => void handleImportUrl()}
          />
        </View>
      </ModalDialog>

      {/* Create Local Profile / Override Dialog */}
      <ModalDialog
        open={showCreateModal() !== null}
        onClose={() => showCreateModal.set(null)}
        maxWidthClass="max-w-lg"
        accessibilityLabel="新建配置或覆写"
      >
        <SectionHeader
          title={showCreateModal() === "override" ? "新建覆写规则" : "新建本地配置文件"}
        />
        <View class="gap-3">
          <TextField
            label="名称"
            value={createName()}
            onChange={(v) => createName.set(v)}
            placeholder="名称"
          />
          <If when={showCreateModal() === "override"}>
            <TextField
              label="说明（可选）"
              value={createDesc()}
              onChange={(v) => createDesc.set(v)}
              placeholder="简短描述此覆写的用途"
            />
          </If>
          <CodeArea
            value={createYaml()}
            onChange={(v) => createYaml.set(v)}
            heightClass="h-56"
          />
        </View>
        <View class="flex-row justify-end gap-2">
          <ActionButton label="取消" onPress={() => showCreateModal.set(null)} />
          <ActionButton
            label="保存"
            variant="primary"
            busy={busy() === "create"}
            onPress={() => void handleCreateSubmit()}
          />
        </View>
      </ModalDialog>

      {/* YAML Code Editor / Preview Dialog */}
      <ModalDialog
        open={editorTarget() !== null}
        onClose={() => editorTarget.set(null)}
        maxWidthClass="max-w-2xl"
        accessibilityLabel="YAML 编辑器"
      >
        <SectionHeader
          title={editorTarget()?.title ?? "YAML 编辑器"}
          subtitle={
            editorTarget()?.readonly
              ? "这是合并基础配置 + 已启用覆写 + 运行参数后实际交给 mihomo 的配置"
              : "保存时自动校验 YAML 语法并在核心运行中热重载"
          }
        />
        <CodeArea
          readonly={editorTarget()?.readonly}
          value={editorText()}
          onChange={(v) => editorText.set(v)}
          heightClass="h-80"
        />
        <View class="flex-row justify-end gap-2">
          <ActionButton label="关闭" onPress={() => editorTarget.set(null)} />
          <If when={!editorTarget()?.readonly}>
            <ActionButton
              label="保存并热重载"
              variant="primary"
              busy={busy() === "save-yaml"}
              onPress={() => void saveEditor()}
            />
          </If>
        </View>
      </ModalDialog>
    </View>
  );
}