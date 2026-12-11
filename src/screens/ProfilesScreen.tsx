import { Scroll, signal, Text, View } from "nsh";
import { Dialog, Input, Progress, Switch } from "nsh/base";
import { api, formatBytes, formatExpireDate, formatTimeAgo } from "../api/native";
import {
  ActionButton,
  Card,
  EmptyState,
  SectionHeader,
  SegmentedControl,
  StatusPill,
} from "../components/ui";
import {
  activeProfileId,
  overrides,
  profiles,
  refreshProxies,
  refreshRules,
  showToast,
} from "../store/appStore";

type SubTab = "profiles" | "overrides";

export function ProfilesScreen() {
  const subTab = signal<SubTab>("profiles");
  const busy = signal<string | null>(null);

  // Import URL dialog state
  const showUrlModal = signal(false);
  const urlInput = signal("");
  const nameInput = signal("");

  // Create Local Profile or Override dialog state
  const showCreateModal = signal<"profile" | "override" | null>(null);
  const createName = signal("");
  const createDesc = signal("");
  const createYaml = signal("");

  // YAML Editor dialog state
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
        profiles.set(res.profiles);
        activeProfileId.set(res.activeProfileId);
        showToast("已创建本地配置", "success");
      } else {
        const res = await api.createOverride(
          createName().trim() || "自定义覆写",
          createDesc().trim(),
          createYaml(),
        );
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
      overrides.set(res.overrides);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleDeleteOverride = async (id: string) => {
    try {
      const res = await api.deleteOverride(id);
      overrides.set(res.overrides);
      showToast("已删除覆写", "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return (
    <View class="flex-1">
      <Scroll class="flex-1" contentClass="p-4 md:p-6 gap-4 pb-10">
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
                  label="+ 新建覆写"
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
                label="+ 订阅链接导入"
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
              onPress={() => openMergedPreview()}
            />
          </View>
        </Card>

        {/* Profiles List */}
        <If when={subTab() === "profiles"}>
          <If
            when={profiles().length > 0}
            else={
              <EmptyState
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
                    <Card
                      class={
                        isActive()
                          ? "border-stash-500 bg-stash-500/4 dark:bg-stash-500/10"
                          : ""
                      }
                    >
                      <View class="gap-3">
                        <View class="flex-row items-start justify-between gap-3">
                          <View class="flex-1 gap-1">
                            <View class="flex-row items-center gap-2 flex-wrap">
                              <Text class="text-base font-bold text-slate-900 dark:text-slate-50">
                                {p().name}
                              </Text>
                              <If when={isActive()}>
                                <StatusPill label="使用中" tone="emerald" />
                              </If>
                              <StatusPill
                                label={p().kind === "remote" ? "远程订阅" : "本地配置"}
                                tone="slate"
                              />
                            </View>
                            <Text class="text-xs text-slate-500 dark:text-slate-400">
                              {p().nodeCount} 节点 · {p().groupCount} 策略组 · {p().ruleCount} 规则 · 更新于 {formatTimeAgo(p().updatedAt)}
                            </Text>
                            <If when={p().url}>
                              <Text
                                class="line-clamp-1 text-[11px] text-slate-400 dark:text-slate-500"
                              >
                                {p().url}
                              </Text>
                            </If>
                          </View>
                        </View>

                        <If when={sub()}>
                          {(info) => (
                            <View class="gap-1.5">
                              <View class="flex-row items-center justify-between">
                                <Text class="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                                  已用 {formatBytes(info().upload + info().download)} / {formatBytes(info().total)}
                                </Text>
                                <Text class="text-xs text-slate-400">
                                  到期 {formatExpireDate(info().expire)}
                                </Text>
                              </View>
                              <Progress
                                value={pct()}
                                trackClass="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                                indicatorClass="h-full rounded-full bg-stash-500"
                              />
                            </View>
                          )}
                        </If>

                        <View class="flex-row items-center gap-2 flex-wrap pt-1 border-t border-slate-100 dark:border-slate-800">
                          <If when={!isActive()}>
                            <ActionButton
                              label="启用"
                              variant="primary"
                              size="sm"
                              busy={busy() === `act:${p().id}`}
                              onPress={() => handleActivateProfile(p().id)}
                            />
                          </If>
                          <If when={p().kind === "remote"}>
                            <ActionButton
                              label="更新订阅"
                              size="sm"
                              busy={busy() === `upd:${p().id}`}
                              onPress={() => handleUpdateProfile(p().id)}
                            />
                          </If>
                          <ActionButton
                            label="编辑 YAML"
                            size="sm"
                            onPress={() => openEditor("profile", p().id, p().name)}
                          />
                          <If when={profiles().length > 1}>
                            <ActionButton
                              label="删除"
                              variant="danger"
                              size="sm"
                              onPress={() => handleDeleteProfile(p().id)}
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

        {/* Overrides List (Stash 覆写体验) */}
        <If when={subTab() === "overrides"}>
          <Card class="p-3.5 bg-stash-500/6 border-stash-500/20">
            <Text class="text-xs text-slate-700 dark:text-slate-300">
              覆写 (Overrides) 按从上到下的顺序叠加在当前配置文件之上，支持 <Text class="font-bold">prepend-rules / append-rules / dns / hosts / proxy-groups</Text> 等语法。远程订阅更新时不会覆盖您的自定义覆写。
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
                          <Text class="text-sm font-bold text-slate-900 dark:text-slate-50">
                            {o().name}
                          </Text>
                          <If when={o().enabled}>
                            <StatusPill label="已生效" tone="emerald" />
                          </If>
                        </View>
                        <Text class="text-xs text-slate-500 dark:text-slate-400">
                          {o().description || "自定义 YAML 覆写"}
                        </Text>
                      </View>
                      <Switch
                        checked={o().enabled}
                        onChange={({ checked }) => handleToggleOverride(o().id, checked)}
                        trackClass="w-11 h-6 rounded-full bg-slate-300 dark:bg-slate-700 checked:bg-stash-500 p-0.5 justify-center"
                        thumbClass="size-5 rounded-full bg-white checked:translate-x-5"
                      />
                    </View>
                    <View class="flex-row items-center gap-2 flex-wrap pt-2 border-t border-slate-100 dark:border-slate-800">
                      <ActionButton
                        label="编辑 YAML"
                        size="sm"
                        onPress={() => openEditor("override", o().id, o().name)}
                      />
                      <If when={idx() > 0}>
                        <ActionButton
                          label="上移"
                          size="sm"
                          onPress={() => handleMoveOverride(o().id, "up")}
                        />
                      </If>
                      <If when={idx() + 1 < overrides().length}>
                        <ActionButton
                          label="下移"
                          size="sm"
                          onPress={() => handleMoveOverride(o().id, "down")}
                        />
                      </If>
                      <ActionButton
                        label="删除"
                        variant="danger"
                        size="sm"
                        onPress={() => handleDeleteOverride(o().id)}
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
      <Dialog
        open={showUrlModal()}
        onOpenChange={({ open }) => showUrlModal.set(open)}
        backdropClass="bg-black/45 items-center justify-center p-4"
        class="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 gap-4"
      >
        <SectionHeader title="从 URL 导入订阅" subtitle="兼容 Clash / Mihomo / Stash YAML 订阅链接" />
        <View class="gap-3">
          <View class="gap-1">
            <Text class="text-xs font-semibold text-slate-600 dark:text-slate-300">订阅链接 *</Text>
            <Input
              value={urlInput()}
              onChange={({ value }) => urlInput.set(value)}
              placeholder="https://example.com/subscribe?token=..."
              autoCapitalize="none"
              autoCorrect={false}
              class="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
            />
          </View>
          <View class="gap-1">
            <Text class="text-xs font-semibold text-slate-600 dark:text-slate-300">备注名称（可选）</Text>
            <Input
              value={nameInput()}
              onChange={({ value }) => nameInput.set(value)}
              placeholder="自动识别或自定义名称"
              class="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
            />
          </View>
        </View>
        <View class="flex-row justify-end gap-2">
          <ActionButton label="取消" onPress={() => showUrlModal.set(false)} />
          <ActionButton
            label="导入并启用"
            variant="primary"
            busy={busy() === "import-url"}
            onPress={() => handleImportUrl()}
          />
        </View>
      </Dialog>

      {/* Create Local Profile / Override Dialog */}
      <Dialog
        open={showCreateModal() !== null}
        onOpenChange={({ open }) => {
          if (!open) showCreateModal.set(null);
        }}
        backdropClass="bg-black/45 items-center justify-center p-4"
        class="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 gap-3"
      >
        <SectionHeader
          title={showCreateModal() === "override" ? "新建覆写规则" : "新建本地配置文件"}
        />
        <Input
          value={createName()}
          onChange={({ value }) => createName.set(value)}
          placeholder="名称"
          class="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
        />
        <If when={showCreateModal() === "override"}>
          <Input
            value={createDesc()}
            onChange={({ value }) => createDesc.set(value)}
            placeholder="说明（可选）"
            class="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
          />
        </If>
        <Input
          multiline
          value={createYaml()}
          onChange={({ value }) => createYaml.set(value)}
          autoCapitalize="none"
          autoCorrect={false}
          class="h-56 rounded-xl bg-slate-100 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
          style={{ fontFamily: "Menlo" }}
        />
        <View class="flex-row justify-end gap-2">
          <ActionButton label="取消" onPress={() => showCreateModal.set(null)} />
          <ActionButton
            label="保存"
            variant="primary"
            busy={busy() === "create"}
            onPress={() => handleCreateSubmit()}
          />
        </View>
      </Dialog>

      {/* YAML Code Editor / Preview Dialog */}
      <Dialog
        open={editorTarget() !== null}
        onOpenChange={({ open }) => {
          if (!open) editorTarget.set(null);
        }}
        backdropClass="bg-black/50 items-center justify-center p-4"
        class="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 gap-3"
      >
        <SectionHeader
          title={editorTarget()?.title ?? "YAML 编辑器"}
          subtitle={
            editorTarget()?.readonly
              ? "这是合并基础配置 + 已启用覆写 + 运行参数后实际交给 mihomo 的配置"
              : "保存时自动校验 YAML 语法并在核心运行中热重载"
          }
        />
        <Input
          multiline
          readonly={editorTarget()?.readonly}
          value={editorText()}
          onChange={({ value }) => editorText.set(value)}
          autoCapitalize="none"
          autoCorrect={false}
          class="h-80 rounded-xl bg-slate-100 dark:bg-slate-950 p-3 text-xs text-slate-900 dark:text-slate-100"
          style={{ fontFamily: "Menlo" }}
        />
        <View class="flex-row justify-end gap-2">
          <ActionButton label="关闭" onPress={() => editorTarget.set(null)} />
          <If when={!editorTarget()?.readonly}>
            <ActionButton
              label="保存并热重载"
              variant="primary"
              busy={busy() === "save-yaml"}
              onPress={() => saveEditor()}
            />
          </If>
        </View>
      </Dialog>
    </View>
  );
}