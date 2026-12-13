import { batch, computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { api, extractProxyGroups } from "../api/native";
import {
  coreStatus,
  customGroups,
  customNodes,
  customProviders,
  profiles,
  proxiesMap,
  refreshMergePlan,
  refreshProxies,
  refreshRules,
  showToast,
} from "../store/appStore";
import type { CustomProviderSourceKind, CustomProxyProvider } from "../types";
import { animateLayout } from "../ui";

/** Redacts query/token credentials from HTTP subscription URLs for display. */
export function maskSensitiveUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const hasQuery = Array.from(parsed.searchParams.keys()).length > 0;
    const segments = parsed.pathname.split("/").filter(Boolean);
    const maskedSegs = segments.map((seg, idx) => {
      if (seg.length >= 16 || idx === segments.length - 1) {
        return `${seg.slice(0, 4)}…`;
      }
      return seg;
    });
    const pathPart = maskedSegs.length > 0 ? `/${maskedSegs.join("/")}` : "";
    const queryPart = hasQuery ? "?***" : "";
    return `${parsed.protocol}//${parsed.host}${pathPart}${queryPart}`;
  } catch {
    if (trimmed.length <= 14) return "***";
    return `${trimmed.slice(0, 8)}…${trimmed.slice(-4)}`;
  }
}

export function createCustomProvidersController() {
  const modalOpen = signal(false);
  const editingId = signal<string | null>(null);
  const enabled = signal(true);
  const nameText = signal("");
  const sourceKind = signal<CustomProviderSourceKind>("http");
  const urlText = signal("");
  const showUrlSecret = signal(false);
  const intervalText = signal("43200");
  const proxyText = signal("DIRECT");
  const profileId = signal<string | null>(null);
  const customNodeIds = signal<string[]>([]);
  const dialerProxyText = signal("");
  const additionalPrefixText = signal("");
  const saving = signal(false);
  const busyId = signal<string | null>(null);

  const selectableCustomNodes = computed(() => customNodes().filter((n) => n.enabled));

  const availableDialerGroups = computed(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (val: string) => {
      const trimmed = val.trim();
      if (
        !trimmed ||
        trimmed === "GLOBAL" ||
        trimmed === "DIRECT" ||
        trimmed === "REJECT" ||
        seen.has(trimmed)
      ) {
        return;
      }
      seen.add(trimmed);
      out.push(trimmed);
    };
    for (const g of customGroups()) {
      if (g.enabled) push(g.name);
    }
    for (const g of extractProxyGroups(proxiesMap(), coreStatus().mode)) {
      push(g.name);
    }
    return out;
  });

  const openCreate = () => {
    batch(() => {
      editingId.set(null);
      enabled.set(true);
      nameText.set("");
      sourceKind.set("http");
      urlText.set("");
      showUrlSecret.set(false);
      intervalText.set("43200");
      proxyText.set("DIRECT");
      profileId.set(profiles()[0]?.id ?? null);
      customNodeIds.set([]);
      dialerProxyText.set("");
      additionalPrefixText.set("");
      modalOpen.set(true);
    });
  };

  const openEdit = (p: CustomProxyProvider) => {
    batch(() => {
      editingId.set(p.id);
      enabled.set(p.enabled);
      nameText.set(p.name);
      sourceKind.set(p.sourceKind);
      urlText.set(p.url);
      showUrlSecret.set(false);
      intervalText.set(String(p.interval || 43200));
      proxyText.set(p.proxy || "DIRECT");
      profileId.set(p.profileId ?? profiles()[0]?.id ?? null);
      customNodeIds.set([...p.customNodeIds]);
      dialerProxyText.set(p.dialerProxy);
      additionalPrefixText.set(p.additionalPrefix);
      modalOpen.set(true);
    });
  };

  const closeModal = () => {
    modalOpen.set(false);
  };

  const toggleCustomNode = (id: string) => {
    const cur = customNodeIds();
    customNodeIds.set(
      cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
    );
  };

  const handleSave = async () => {
    saving.set(true);
    try {
      const parsedInterval = Number.parseInt(intervalText().trim(), 10);
      const payload: CustomProxyProvider = {
        id: editingId() ?? "",
        name: nameText().trim(),
        enabled: enabled(),
        sourceKind: sourceKind(),
        url: urlText().trim(),
        interval:
          Number.isFinite(parsedInterval) && parsedInterval > 0
            ? parsedInterval
            : 43200,
        proxy: proxyText().trim() || "DIRECT",
        profileId: profileId(),
        customNodeIds: customNodeIds(),
        dialerProxy: dialerProxyText().trim(),
        additionalPrefix: additionalPrefixText().trim() ? additionalPrefixText() : "",
        updatedAt: 0,
      };
      const res = await api.saveCustomProvider(payload);
      animateLayout("ease");
      batch(() => {
        customProviders.set(res.providers);
        modalOpen.set(false);
      });
      showToast(t("customProviders.savedToast"), "success");
      await Promise.all([refreshMergePlan(), refreshProxies(), refreshRules()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      saving.set(false);
    }
  };

  const handleToggle = async (p: CustomProxyProvider, next: boolean) => {
    busyId.set(p.id);
    try {
      const res = await api.toggleCustomProvider(p.id, next);
      animateLayout("ease");
      customProviders.set(res.providers);
      showToast(
        t(next ? "customProviders.enabledToast" : "customProviders.disabledToast"),
        "info",
      );
      await Promise.all([refreshMergePlan(), refreshProxies(), refreshRules()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busyId.set(null);
    }
  };

  const handleDelete = async (p: CustomProxyProvider) => {
    busyId.set(p.id);
    try {
      const res = await api.deleteCustomProvider(p.id);
      animateLayout("ease");
      customProviders.set(res.providers);
      showToast(t("customProviders.deletedToast"), "info");
      await Promise.all([refreshMergePlan(), refreshProxies(), refreshRules()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busyId.set(null);
    }
  };

  return {
    providers: customProviders,
    profiles,
    customNodes: selectableCustomNodes,
    availableDialerGroups,
    modalOpen,
    editingId,
    enabled,
    nameText,
    sourceKind,
    urlText,
    showUrlSecret,
    intervalText,
    proxyText,
    profileId,
    customNodeIds,
    dialerProxyText,
    additionalPrefixText,
    saving,
    busyId,
    openCreate,
    openEdit,
    closeModal,
    toggleCustomNode,
    handleSave,
    handleToggle,
    handleDelete,
  };
}
