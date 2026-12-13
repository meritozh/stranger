import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import {
  customBases,
  customNodes,
  customProviders,
  mergePlanState,
  overrides,
  profiles,
  refreshMergePlan,
  refreshProxies,
  refreshRules,
  showToast,
} from "../store/appStore";
import { animateLayout } from "../ui";

export type ProfilesSubTab = "profiles" | "base" | "proxy" | "rule" | "compose";

export interface YamlEditorTarget {
  kind: "profile" | "base" | "override" | "preview";
  id: string;
  title: string;
  readonly?: boolean;
}

const DEFAULT_LOCAL_PROFILE_YAML =
  "proxies: []\nproxy-groups:\n  - name: PROXY\n    type: select\n    proxies:\n      - DIRECT\nrules:\n  - MATCH,PROXY\n";

const DEFAULT_BASE_YAML = `dns:
  enable: true
  ipv6: false
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  default-nameserver:
    - 223.5.5.5
    - 119.29.29.29
  nameserver:
    - https://dns.alidns.com/dns-query
    - https://doh.pub/dns-query
  fallback:
    - https://1.1.1.1/dns-query
    - https://dns.google/dns-query

sniffer:
  enable: true
  sniff:
    TLS:
      ports: [443, 8443]
    HTTP:
      ports: [80, 8080-8880]
`;

const DEFAULT_OVERRIDE_YAML = "prepend-rules:\n  - DOMAIN-SUFFIX,example.com,PROXY\n";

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

  const showCreateModal = signal<"profile" | "base" | "override" | null>(null);
  const createName = signal("");
  const createDesc = signal("");
  const createYaml = signal("");

  const openCreateProfileModal = () => {
    createName.set("");
    createDesc.set("");
    createYaml.set(DEFAULT_LOCAL_PROFILE_YAML);
    showCreateModal.set("profile");
  };

  const openCreateBaseModal = () => {
    createName.set("");
    createDesc.set("");
    createYaml.set(DEFAULT_BASE_YAML);
    showCreateModal.set("base");
  };

  const openCreateOverrideModal = () => {
    createName.set("");
    createDesc.set("");
    createYaml.set(DEFAULT_OVERRIDE_YAML);
    showCreateModal.set("override");
  };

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
        showToast(t("toast.localProfileCreated"), "success");
      } else if (kind === "base") {
        const res = await api.createCustomBase(
          createName().trim() || t("customBases.defaultName"),
          createDesc().trim(),
          createYaml(),
        );
        animateLayout("ease");
        customBases.set(res.bases);
        showToast(t("customBases.createdToast"), "success");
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
      showToast(t("toast.profileDeleted"), "info");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleDeleteBase = async (id: string) => {
    try {
      const res = await api.deleteCustomBase(id);
      animateLayout("ease");
      customBases.set(res.bases);
      showToast(t("customBases.deletedToast"), "info");
      await Promise.all([refreshProxies(), refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const isBaseInMergePlan = (id: string): boolean => {
    return mergePlanState()?.resolved.generalSource === id;
  };

  const isProfileInMergePlan = (id: string): boolean => {
    const resolved = mergePlanState()?.resolved;
    if (resolved) {
      if (
        resolved.generalSource === id ||
        resolved.proxiesSources.includes(id) ||
        resolved.groupsSources.includes(id) ||
        resolved.ruleProvidersSources.includes(id) ||
        resolved.rulesSources.includes(id)
      ) {
        return true;
      }
    } else if (profiles()[0]?.id === id) {
      return true;
    }
    return customProviders().some((p) => p.enabled && p.profileId === id);
  };

  const openEditor = async (kind: "profile" | "base" | "override", id: string, title: string) => {
    try {
      const res =
        kind === "profile"
          ? await api.getProfileContent(id)
          : kind === "base"
            ? await api.getCustomBaseContent(id)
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
      } else if (target.kind === "base") {
        const res = await api.saveCustomBaseContent(target.id, editorText());
        customBases.set(res.bases);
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
    openCreateProfileModal,
    openCreateBaseModal,
    openCreateOverrideModal,
    editorTarget,
    editorText,
    editorSearch,
    editorSoftWrap,
    editorLineCount,
    handleImportUrl,
    handleCreateSubmit,
    handleUpdateProfile,
    handleDeleteProfile,
    handleDeleteBase,
    isBaseInMergePlan,
    isProfileInMergePlan,
    openEditor,
    openMergedPreview,
    closeEditor,
    saveEditor,
    handleToggleOverride,
    handleMoveOverride,
    handleImportNodeUri,
    handleToggleCustomNode,
    handleDeleteCustomNode,
    handleDeleteOverride,
  };
}
