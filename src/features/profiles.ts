import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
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
import { animateLayout } from "../ui";

export type ProfilesSubTab = "profiles" | "nodes" | "overrides" | "compose";

export interface YamlEditorTarget {
  kind: "profile" | "override" | "preview";
  id: string;
  title: string;
  readonly?: boolean;
}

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

  const showNodeModal = signal(false);
  const nodeUriInput = signal("");

  const showCreateModal = signal<"profile" | "override" | null>(null);
  const createName = signal("");
  const createDesc = signal("");
  const createYaml = signal("");

  const editorTarget = signal<YamlEditorTarget | null>(null);
  const editorText = signal("");
  const editorSearch = signal("");
  const editorSoftWrap = signal(false);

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
      const next: YamlEditorTarget = { kind, id, title };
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
        const res = await api.saveOverrideContent(target.id, editorText());
        overrides.set(res.overrides);
      }
      editorTarget.set(null);
      options.onCloseEditor?.();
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

  return {
    subTab,
    busy,
    showUrlModal,
    urlInput,
    nameInput,
    showNodeModal,
    nodeUriInput,
    showCreateModal,
    createName,
    createDesc,
    createYaml,
    editorTarget,
    editorText,
    editorSearch,
    editorSoftWrap,
    editorLineCount,
    handleImportUrl,
    handleCreateSubmit,
    handleActivateProfile,
    handleUpdateProfile,
    handleDeleteProfile,
    openEditor,
    openMergedPreview,
    closeEditor,
    saveEditor,
    handleToggleOverride,
    handleMoveOverride,
    handleToggleMerge,
    handleImportNodeUri,
    handleToggleCustomNode,
    handleDeleteCustomNode,
    handleDeleteOverride,
  };
}
