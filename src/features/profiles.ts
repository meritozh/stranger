import { computed, Picker, signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import type { ProfileFetchMode, ProfileMeta } from "../types";
import {
  activeProfileId,
  overrides,
  profiles,
  refreshProxies,
  refreshRules,
  showToast,
} from "../store/appStore";
import { animateLayout } from "../ui";

export type ProfilesSubTab = "profiles" | "yaml";

export interface YamlEditorTarget {
  kind: "profile" | "override" | "preview";
  id: string;
  title: string;
  readonly?: boolean;
}

const DEFAULT_LOCAL_PROFILE_YAML =
  "proxies: []\nproxy-groups:\n  - name: PROXY\n    type: select\n    proxies:\n      - DIRECT\nrules:\n  - MATCH,PROXY\n";

const DEFAULT_OVERRIDE_YAML = `# 支持 proxy-providers / prepend-proxies / prepend-proxy-groups / rule-providers / prepend-rules / append-rules / rules / dns
prepend-rules:
  - DOMAIN-SUFFIX,example.com,PROXY
`;

export interface ProfilesControllerOptions {
  onOpenEditor?: (target: YamlEditorTarget) => void;
  onCloseEditor?: () => void;
}

export function createProfilesController(options: ProfilesControllerOptions = {}) {
  const subTab = signal<ProfilesSubTab>("profiles");
  const busy = signal<string | null>(null);

  const showUrlModal = signal(false);
  const urlInput = signal("");
  const nameInput = signal("");
  const urlIntervalHours = signal<"0" | "6" | "12" | "24" | "72" | "168">("24");
  const urlFetchMode = signal<ProfileFetchMode>("auto");
  const urlUserAgent = signal("");
  const urlAllowInsecure = signal(false);

  const editingSubId = signal<string | null>(null);
  const optName = signal("");
  const optUrl = signal("");
  const optIntervalHours = signal<"0" | "6" | "12" | "24" | "72" | "168">("0");
  const optFetchMode = signal<ProfileFetchMode>("auto");
  const optUserAgent = signal("");
  const optAllowInsecure = signal(false);

  const showCreateModal = signal<"profile" | "override" | null>(null);
  const createName = signal("");
  const createDesc = signal("");
  const createYaml = signal("");

  const openCreateProfileModal = () => {
    createName.set("");
    createDesc.set("");
    createYaml.set(DEFAULT_LOCAL_PROFILE_YAML);
    showCreateModal.set("profile");
  };

  const openCreateOverrideModal = () => {
    createName.set("");
    createDesc.set("");
    createYaml.set(DEFAULT_OVERRIDE_YAML);
    showCreateModal.set("override");
  };

  const editorTarget = signal<YamlEditorTarget | null>(null);
  const editorName = signal("");
  const editorDesc = signal("");
  const editorText = signal("");
  const editorSearch = signal("");
  const editorSoftWrap = signal(false);

  const editorLineCount = computed(() => {
    const txt = editorText();
    if (!txt) return 0;
    return txt.split("\n").length;
  });

  const resolvedActiveProfileId = computed(
    () => activeProfileId() ?? profiles()[0]?.id ?? null,
  );

  const isActiveProfile = (id: string): boolean => resolvedActiveProfileId() === id;

  const handleActivateProfile = async (id: string) => {
    if (isActiveProfile(id)) return;
    busy.set(`act:${id}`);
    try {
      const res = await api.activateProfile(id);
      animateLayout("ease");
      activeProfileId.set(res.activeProfileId ?? id);
      profiles.set(res.profiles);
      showToast(t("toast.profileActivated"), "success");
      await Promise.all([refreshProxies(), refreshRules()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const normalizeIntervalOption = (
    h?: number,
  ): "0" | "6" | "12" | "24" | "72" | "168" => {
    if (!h || h <= 0) return "0";
    if (h <= 6) return "6";
    if (h <= 12) return "12";
    if (h <= 24) return "24";
    if (h <= 72) return "72";
    return "168";
  };

  const openSubOptionsModal = (p: ProfileMeta) => {
    editingSubId.set(p.id);
    optName.set(p.name);
    optUrl.set(p.url ?? "");
    optIntervalHours.set(normalizeIntervalOption(p.updateIntervalHours));
    optFetchMode.set(p.fetchMode ?? "auto");
    optUserAgent.set(p.userAgent ?? "");
    optAllowInsecure.set(Boolean(p.allowInsecure));
  };

  const handleSaveSubOptions = async () => {
    const id = editingSubId();
    if (!id) return;
    busy.set("sub-options");
    try {
      const res = await api.updateProfileOptions({
        id,
        name: optName().trim() || undefined,
        url: optUrl().trim() || undefined,
        updateIntervalHours: Number(optIntervalHours()),
        fetchMode: optFetchMode(),
        userAgent: optUserAgent().trim(),
        allowInsecure: optAllowInsecure(),
      });
      profiles.set(res.profiles);
      editingSubId.set(null);
      showToast(t("toast.profileOptionsSaved"), "success");
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleImportUrl = async () => {
    const url = urlInput().trim();
    if (!url) {
      showToast(t("toast.enterSubUrl"), "error");
      return;
    }
    busy.set("import-url");
    try {
      const res = await api.importProfileUrl({
        url,
        name: nameInput().trim() || undefined,
        updateIntervalHours: Number(urlIntervalHours()),
        fetchMode: urlFetchMode(),
        userAgent: urlUserAgent().trim() || undefined,
        allowInsecure: urlAllowInsecure(),
      });
      animateLayout("ease");
      profiles.set(res.profiles);
      if (res.activeProfileId !== undefined) {
        activeProfileId.set(res.activeProfileId);
      }
      showUrlModal.set(false);
      urlInput.set("");
      nameInput.set("");
      urlUserAgent.set("");
      urlAllowInsecure.set(false);
      showToast(t("toast.subImported"), "success");
      await Promise.all([refreshProxies(), refreshRules()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleImportLocalFile = async () => {
    busy.set("import-file");
    try {
      const picked = await Picker.pickFiles({
        multiple: false,
        filters: [{ name: "YAML", extensions: ["yaml", "yml"] }],
      });
      const first = picked[0];
      if (!first || !first.file) return;
      const content = await first.file.text();
      const cleanName = first.name.replace(/.(ya?ml)$/i, "").trim() || t("profiles.defaultLocalName");
      const res = await api.importProfileLocal(cleanName, content);
      animateLayout("ease");
      profiles.set(res.profiles);
      if (res.activeProfileId !== undefined) {
        activeProfileId.set(res.activeProfileId);
      }
      showToast(t("toast.localFileImported", { name: cleanName }), "success");
      await Promise.all([refreshProxies(), refreshRules()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleUpdateAllProfiles = async () => {
    busy.set("update-all");
    try {
      const res = await api.updateAllProfiles();
      profiles.set(res.profiles);
      if (res.failedCount > 0) {
        showToast(
          t("toast.profilesAllUpdatedPartial", {
            updated: res.updatedCount,
            failed: res.failedCount,
          }),
          "info",
        );
      } else {
        showToast(t("toast.profilesAllUpdated", { updated: res.updatedCount }), "success");
      }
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
          createName().trim() || t("profiles.defaultLocalName"),
          createYaml(),
        );
        animateLayout("ease");
        profiles.set(res.profiles);
        if (res.activeProfileId !== undefined) {
          activeProfileId.set(res.activeProfileId);
        }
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
      showToast(t("toast.profileUpdated"), "success");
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
      if (res.activeProfileId !== undefined) {
        activeProfileId.set(res.activeProfileId);
      }
      showToast(t("toast.profileDeleted"), "info");
      await Promise.all([refreshProxies(), refreshRules()]);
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
      const next: YamlEditorTarget = { kind, id, title };
      editorName.set(title);
      editorDesc.set(
        kind === "override"
          ? (overrides().find((o) => o.id === id)?.description ?? "")
          : "",
      );
      editorText.set(res.content);
      editorSearch.set("");
      editorTarget.set(next);
      options.onOpenEditor?.(next);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const openMergedPreview = async () => {
    try {
      const preview = await api.previewMergedConfig();
      const next: YamlEditorTarget = {
        kind: "preview",
        id: "runtime",
        title: t("profiles.mergedTitle", {
          nodes: preview.nodeCount,
          rules: preview.ruleCount,
        }),
        readonly: true,
      };
      editorText.set(preview.yaml);
      editorSearch.set("");
      editorTarget.set(next);
      options.onOpenEditor?.(next);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const closeEditor = () => {
    editorTarget.set(null);
    options.onCloseEditor?.();
  };

  const saveEditor = async (targetOverride?: YamlEditorTarget) => {
    const target = targetOverride ?? editorTarget();
    if (!target || target.readonly) return;
    busy.set("save-yaml");
    try {
      if (target.kind === "profile") {
        const res = await api.saveProfileContent(target.id, editorText());
        profiles.set(res.profiles);
      } else {
        const nextName = editorName().trim();
        if (!nextName) {
          showToast(t("toast.enterOverrideName"), "error");
          return;
        }
        const res = await api.saveOverrideContent(
          target.id,
          editorText(),
          nextName,
          editorDesc().trim(),
        );
        overrides.set(res.overrides);
      }
      editorTarget.set(null);
      options.onCloseEditor?.();
      showToast(t("toast.yamlSaved"), "success");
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
      showToast(enabled ? t("toast.overrideEnabled") : t("toast.overrideDisabled"), "success");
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
      await Promise.all([refreshProxies(), refreshRules()]);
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
      await Promise.all([refreshProxies(), refreshRules()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return {
    subTab,
    busy,
    showUrlModal,
    urlInput,
    nameInput,
    urlIntervalHours,
    urlFetchMode,
    urlUserAgent,
    urlAllowInsecure,
    editingSubId,
    optName,
    optUrl,
    optIntervalHours,
    optFetchMode,
    optUserAgent,
    optAllowInsecure,
    openSubOptionsModal,
    handleSaveSubOptions,
    handleImportLocalFile,
    handleUpdateAllProfiles,
    showCreateModal,
    createName,
    createDesc,
    createYaml,
    openCreateProfileModal,
    openCreateOverrideModal,
    editorTarget,
    editorName,
    editorDesc,
    editorText,
    editorSearch,
    editorSoftWrap,
    editorLineCount,
    isActiveProfile,
    handleActivateProfile,
    handleImportUrl,
    handleCreateSubmit,
    handleUpdateProfile,
    handleDeleteProfile,
    openEditor,
    openMergedPreview,
    closeEditor,
    saveEditor,
    handleToggleOverride,
    handleMoveOverride,
    handleDeleteOverride,
  };
}