import { batch, computed, signal, untracked } from "nsh";
import { t } from "nsh/i18n";
import { api, extractProxyGroups } from "../api/native";
import {
  coreStatus,
  customGroups,
  customProviders,
  proxiesMap,
  proxyProviders,
  refreshCustomGroups,
  refreshMergePlan,
  refreshProxies,
  refreshRules,
  showToast,
} from "../store/appStore";
import type {
  CustomGroupMemberMode,
  CustomGroupType,
  CustomProxyGroup,
} from "../types";
import { animateLayout } from "../ui";

const GROUP_TYPES = new Set([
  "Selector",
  "URLTest",
  "Fallback",
  "LoadBalance",
  "Relay",
  "Smart",
  "Direct",
  "Reject",
]);

function splitList(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function createCustomGroupsController() {
  const showModal = signal(false);
  const editingId = signal<string | null>(null);
  const saving = signal(false);
  const busyId = signal<string | null>(null);

  const name = signal("");
  const enabled = signal(true);
  const order = signal(0);
  const groupType = signal<CustomGroupType>("select");
  const memberMode = signal<CustomGroupMemberMode>("include_all_proxies");
  const proxiesList = signal<string[]>([]);
  const manualProxyInput = signal("");
  const useProviders = signal<string[]>([]);
  const providerInput = signal("");
  const filter = signal("");
  const excludeFilter = signal("");
  const testUrl = signal("");
  const intervalText = signal("300");
  const toleranceText = signal("50");
  const nodeSearch = signal("");

  const availableGroups = computed(() => {
    const current = name().trim();
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (val: string) => {
      const trimmed = val.trim();
      if (!trimmed || trimmed === "GLOBAL" || trimmed === current || seen.has(trimmed)) {
        return;
      }
      seen.add(trimmed);
      out.push(trimmed);
    };
    for (const g of customGroups()) {
      push(g.name);
    }
    for (const g of extractProxyGroups(proxiesMap(), coreStatus().mode)) {
      push(g.name);
    }
    return out;
  });

  const availableProviders = computed(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (val: string | null | undefined) => {
      const trimmed = val?.trim() ?? "";
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      out.push(trimmed);
    };
    for (const k of Object.keys(proxyProviders())) {
      push(k);
    }
    for (const cp of customProviders()) {
      if (cp.enabled) push(cp.name);
    }
    return out;
  });

  const availableNodes = computed(() => {
    const q = nodeSearch().trim().toLowerCase();
    return Object.values(proxiesMap())
      .filter(
        (p) =>
          !GROUP_TYPES.has(p.type) &&
          p.name !== "GLOBAL" &&
          p.name !== "DIRECT" &&
          p.name !== "REJECT",
      )
      .map((p) => p.name)
      .filter((n) => !q || n.toLowerCase().includes(q))
      .slice(0, 60);
  });

  const openCreate = () => {
    untracked(() => {
      batch(() => {
        editingId.set(null);
        name.set("");
        enabled.set(true);
        order.set(customGroups().length);
        groupType.set("select");
        memberMode.set("include_all_proxies");
        proxiesList.set(["DIRECT"]);
        manualProxyInput.set("");
        useProviders.set([]);
        providerInput.set("");
        filter.set("");
        excludeFilter.set("");
        testUrl.set("");
        intervalText.set("300");
        toleranceText.set("50");
        nodeSearch.set("");
      });
    });
    showModal.set(true);
  };

  const openEdit = (group: CustomProxyGroup) => {
    untracked(() => {
      batch(() => {
        editingId.set(group.id);
        name.set(group.name);
        enabled.set(group.enabled);
        order.set(group.order);
        groupType.set(group.groupType || "select");
        memberMode.set(group.memberMode || "include_all_proxies");
        proxiesList.set([...(group.proxies ?? [])]);
        manualProxyInput.set("");
        useProviders.set([...(group.useProviders ?? [])]);
        providerInput.set("");
        filter.set(group.filter ?? "");
        excludeFilter.set(group.excludeFilter ?? "");
        testUrl.set(group.testUrl ?? "");
        intervalText.set(String(group.interval || 300));
        toleranceText.set(group.tolerance != null ? String(group.tolerance) : "50");
        nodeSearch.set("");
      });
    });
    showModal.set(true);
  };

  const toggleMemberProxy = (member: string) => {
    const tName = member.trim();
    if (!tName) return;
    proxiesList.update((prev) =>
      prev.includes(tName) ? prev.filter((item) => item !== tName) : [...prev, tName],
    );
  };

  const addManualProxy = () => {
    const entries = splitList(manualProxyInput());
    if (entries.length === 0) return;
    proxiesList.update((prev) => {
      const next = [...prev];
      for (const e of entries) {
        if (!next.includes(e)) next.push(e);
      }
      return next;
    });
    manualProxyInput.set("");
  };

  const removeMemberProxy = (member: string) => {
    proxiesList.update((prev) => prev.filter((item) => item !== member));
  };

  const toggleUseProvider = (prov: string) => {
    const pName = prov.trim();
    if (!pName) return;
    useProviders.update((prev) =>
      prev.includes(pName) ? prev.filter((item) => item !== pName) : [...prev, pName],
    );
  };

  const addManualProvider = () => {
    const entries = splitList(providerInput());
    if (entries.length === 0) return;
    useProviders.update((prev) => {
      const next = [...prev];
      for (const e of entries) {
        if (!next.includes(e)) next.push(e);
      }
      return next;
    });
    providerInput.set("");
  };

  const buildPayload = (): CustomProxyGroup => {
    const mergedProxies = [...proxiesList()];
    for (const extra of splitList(manualProxyInput())) {
      if (!mergedProxies.includes(extra)) mergedProxies.push(extra);
    }
    const mergedProviders = [...useProviders()];
    for (const extra of splitList(providerInput())) {
      if (!mergedProviders.includes(extra)) mergedProviders.push(extra);
    }
    const parsedInterval = Number.parseInt(intervalText().trim(), 10);
    const parsedTol = Number.parseInt(toleranceText().trim(), 10);
    return {
      id: editingId() ?? "",
      name: name().trim(),
      enabled: enabled(),
      order: order(),
      groupType: groupType(),
      memberMode: memberMode(),
      proxies: mergedProxies,
      useProviders: mergedProviders,
      filter: filter().trim(),
      excludeFilter: excludeFilter().trim(),
      testUrl: testUrl().trim(),
      interval: Number.isFinite(parsedInterval) && parsedInterval > 0 ? parsedInterval : 300,
      tolerance:
        groupType() === "url-test"
          ? Number.isFinite(parsedTol) && parsedTol >= 0
            ? parsedTol
            : 50
          : null,
      updatedAt: 0,
    };
  };

  const syncAfterMutation = async (groups: CustomProxyGroup[]) => {
    animateLayout("ease");
    customGroups.set(groups);
    await Promise.all([refreshMergePlan(), refreshProxies(), refreshRules()]);
  };

  const handleSave = async () => {
    saving.set(true);
    try {
      const res = await api.saveCustomGroup(buildPayload());
      showModal.set(false);
      await syncAfterMutation(res.groups);
      showToast(t("customGroups.savedToast"), "success");
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      saving.set(false);
    }
  };

  const handleToggle = async (id: string, nextEnabled: boolean) => {
    busyId.set(`toggle:${id}`);
    try {
      const res = await api.toggleCustomGroup(id, nextEnabled);
      await syncAfterMutation(res.groups);
      showToast(
        nextEnabled ? t("customGroups.enabledToast") : t("customGroups.disabledToast"),
        nextEnabled ? "success" : "info",
      );
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busyId.set(null);
    }
  };

  const handleMove = async (id: string, direction: "up" | "down") => {
    busyId.set(`move:${id}`);
    try {
      const res = await api.moveCustomGroup(id, direction);
      await syncAfterMutation(res.groups);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busyId.set(null);
    }
  };

  const handleDelete = async (id: string) => {
    busyId.set(`del:${id}`);
    try {
      const res = await api.deleteCustomGroup(id);
      await syncAfterMutation(res.groups);
      showToast(t("customGroups.deletedToast"), "info");
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busyId.set(null);
    }
  };

  return {
    showModal,
    editingId,
    saving,
    busyId,
    name,
    enabled,
    groupType,
    memberMode,
    proxiesList,
    manualProxyInput,
    useProviders,
    providerInput,
    filter,
    excludeFilter,
    testUrl,
    intervalText,
    toleranceText,
    nodeSearch,
    availableGroups,
    availableProviders,
    availableNodes,
    openCreate,
    openEdit,
    toggleMemberProxy,
    addManualProxy,
    removeMemberProxy,
    toggleUseProvider,
    addManualProvider,
    handleSave,
    handleToggle,
    handleMove,
    handleDelete,
    refreshCustomGroups,
  };
}
