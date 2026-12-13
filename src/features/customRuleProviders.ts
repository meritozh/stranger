import { computed, signal } from "nsh";
import { t } from "nsh/i18n";
import { api, extractProxyGroups } from "../api/native";
import {
  coreStatus,
  customGroups,
  customRuleProviders,
  proxiesMap,
  refreshMergePlan,
  refreshRules,
  showToast,
} from "../store/appStore";
import type {
  CustomRuleProvider,
  RuleProviderBehavior,
  RuleProviderFormat,
} from "../types";
import { animateLayout } from "../ui";

const RESERVED_TARGETS = new Set(["DIRECT", "REJECT", "GLOBAL"]);

export function createCustomRuleProvidersController() {
  const showModal = signal(false);
  const editingId = signal<string | null>(null);
  const nameText = signal("");
  const urlText = signal("");
  const behavior = signal<RuleProviderBehavior>("domain");
  const format = signal<RuleProviderFormat>("yaml");
  const targetText = signal("DIRECT");
  const noResolve = signal(false);
  const intervalText = signal("86400");
  const busy = signal<"save" | "preset" | null>(null);

  let autoNamed = true;

  const targetSuggestions = computed(() => {
    const names = new Set<string>();
    for (const g of extractProxyGroups(proxiesMap(), coreStatus().mode)) {
      if (!RESERVED_TARGETS.has(g.name)) names.add(g.name);
    }
    for (const cg of customGroups()) {
      if (cg.enabled && cg.name.trim() && !RESERVED_TARGETS.has(cg.name.trim())) {
        names.add(cg.name.trim());
      }
    }
    return Array.from(names);
  });

  const defaultProxyTarget = computed(() => targetSuggestions()[0] ?? "PROXY");

  const openCreate = () => {
    autoNamed = true;
    editingId.set(null);
    nameText.set("");
    urlText.set("");
    behavior.set("domain");
    format.set("yaml");
    targetText.set(defaultProxyTarget());
    noResolve.set(false);
    intervalText.set("86400");
    showModal.set(true);
  };

  const openEdit = (p: CustomRuleProvider) => {
    autoNamed = false;
    editingId.set(p.id);
    nameText.set(p.name);
    urlText.set(p.url);
    behavior.set(p.behavior);
    format.set(p.format);
    targetText.set(p.target);
    noResolve.set(p.noResolve);
    intervalText.set(String(p.interval || 86400));
    showModal.set(true);
  };

  const handleNameChange = (value: string) => {
    autoNamed = false;
    nameText.set(value);
  };

  const handleUrlChange = (nextUrl: string) => {
    urlText.set(nextUrl);
    if (editingId()) return;

    const cleanUrl = nextUrl.trim().split(/[?#]/)[0] ?? "";
    const lowerUrl = cleanUrl.toLowerCase();
    const rawFile = cleanUrl.split("/").pop() ?? "";
    const stem = rawFile.replace(/\.(txt|yaml|yml|mrs|list)$/i, "").trim();

    if (stem && (autoNamed || !nameText().trim())) {
      autoNamed = true;
      nameText.set(stem);
    }

    if (lowerUrl.endsWith(".mrs")) {
      format.set("mrs");
    } else if (lowerUrl.endsWith(".list")) {
      format.set("text");
    } else if (
      lowerUrl.endsWith(".txt") ||
      lowerUrl.endsWith(".yaml") ||
      lowerUrl.endsWith(".yml")
    ) {
      format.set("yaml");
    }

    const lowerStem = stem.toLowerCase();
    if (lowerStem.includes("cidr") || /(^|[-_])ip($|[-_])/.test(lowerStem)) {
      behavior.set("ipcidr");
      noResolve.set(true);
    } else if (lowerStem.includes("classical")) {
      behavior.set("classical");
    } else if (stem) {
      behavior.set("domain");
      noResolve.set(false);
    }

    if (lowerStem.includes("reject") || lowerStem === "ad" || lowerStem.includes("ads")) {
      targetText.set("REJECT");
    } else if (
      ["direct", "private", "apple", "icloud", "cncidr", "lancidr"].some((k) =>
        lowerStem.includes(k),
      )
    ) {
      targetText.set("DIRECT");
    } else if (
      ["proxy", "gfw", "google", "telegram", "tld-not-cn"].some((k) =>
        lowerStem.includes(k),
      )
    ) {
      targetText.set(defaultProxyTarget());
    }
  };

  const handleSave = async () => {
    const name = nameText().trim();
    const url = urlText().trim();
    const target = targetText().trim();
    if (!name || !url || !target) return;

    const interval = Math.max(60, Number.parseInt(intervalText(), 10) || 86400);
    busy.set("save");
    try {
      const res = await api.saveCustomRuleProvider({
        id: editingId() ?? undefined,
        name,
        url,
        behavior: behavior(),
        format: format(),
        target,
        noResolve: behavior() !== "domain" && noResolve(),
        interval,
      });
      animateLayout("ease");
      customRuleProviders.set(res.providers);
      showModal.set(false);
      showToast(t("ruleProviders.savedToast"), "success");
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  const handleToggle = async (id: string, enabled: boolean) => {
    try {
      const res = await api.toggleCustomRuleProvider(id, enabled);
      customRuleProviders.set(res.providers);
      showToast(
        enabled ? t("ruleProviders.enabledToast") : t("ruleProviders.disabledToast"),
        "success",
      );
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleMove = async (id: string, direction: "up" | "down") => {
    try {
      const res = await api.moveCustomRuleProvider(id, direction);
      animateLayout("ease");
      customRuleProviders.set(res.providers);
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await api.deleteCustomRuleProvider(id);
      animateLayout("ease");
      customRuleProviders.set(res.providers);
      showToast(t("ruleProviders.deletedToast"), "info");
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleImportLoyalsoldier = async () => {
    busy.set("preset");
    try {
      const res = await api.importRuleProviderPreset("loyalsoldier", defaultProxyTarget());
      animateLayout("ease");
      customRuleProviders.set(res.providers);
      showToast(t("ruleProviders.presetImportedToast", { count: res.added }), "success");
      await Promise.all([refreshRules(), refreshMergePlan()]);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      busy.set(null);
    }
  };

  return {
    showModal,
    editingId,
    nameText,
    urlText,
    behavior,
    format,
    targetText,
    noResolve,
    intervalText,
    busy,
    targetSuggestions,
    openCreate,
    openEdit,
    handleNameChange,
    handleUrlChange,
    handleSave,
    handleToggle,
    handleMove,
    handleDelete,
    handleImportLoyalsoldier,
  };
}
