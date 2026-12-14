import { signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import {
  customRuleProviders,
  refreshMergePlan,
  refreshRules,
  showToast,
} from "../store/appStore";
import type {
  CustomRuleProvider,
  RuleProviderBehavior,
  RuleProviderFormat,
  RuleProviderType,
} from "../types";
import { animateLayout } from "../ui";

export type RuleProviderInputMode = "form" | "yaml";
export type RuleProviderYamlMode = "merge" | "replace";

export function formatRuleProvidersAsYaml(list: CustomRuleProvider[]): string {
  if (list.length === 0) return "";
  const lines: string[] = ["rule-providers:"];
  for (const p of list) {
    lines.push(`  ${p.name}:`);
    lines.push(`    type: ${p.providerType || "http"}`);
    lines.push(`    behavior: ${p.behavior || "domain"}`);
    if (p.format && p.format !== "yaml") {
      lines.push(`    format: ${p.format}`);
    }
    if ((p.providerType || "http") === "http" && p.url) {
      lines.push(`    url: "${p.url}"`);
    }
    const pathVal = p.path?.trim() || `./ruleset/${p.name}.${p.format === "mrs" ? "mrs" : p.format === "text" ? "txt" : "yaml"}`;
    lines.push(`    path: ${pathVal}`);
    if ((p.providerType || "http") === "http") {
      lines.push(`    interval: ${p.interval || 86400}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function createCustomRuleProvidersController() {
  const showModal = signal(false);
  const editingId = signal<string | null>(null);
  const inputMode = signal<RuleProviderInputMode>("form");
  const providerType = signal<RuleProviderType>("http");
  const nameText = signal("");
  const urlText = signal("");
  const pathText = signal("");
  const behavior = signal<RuleProviderBehavior>("domain");
  const format = signal<RuleProviderFormat>("yaml");
  const intervalText = signal("86400");
  const yamlText = signal("");
  const yamlMode = signal<RuleProviderYamlMode>("merge");
  const busy = signal(false);

  let autoNamed = true;
  let autoPath = true;

  const openCreate = (mode: RuleProviderInputMode = "form") => {
    autoNamed = true;
    autoPath = true;
    editingId.set(null);
    inputMode.set(mode);
    providerType.set("http");
    nameText.set("");
    urlText.set("");
    pathText.set("");
    behavior.set("domain");
    format.set("yaml");
    intervalText.set("86400");
    yamlText.set("");
    yamlMode.set("merge");
    showModal.set(true);
  };

  const openEdit = (p: CustomRuleProvider) => {
    autoNamed = false;
    autoPath = false;
    editingId.set(p.id);
    inputMode.set("form");
    providerType.set(p.providerType === "file" ? "file" : "http");
    nameText.set(p.name);
    urlText.set(p.url);
    pathText.set(p.path ?? "");
    behavior.set(p.behavior);
    format.set(p.format);
    intervalText.set(String(p.interval || 86400));
    showModal.set(true);
  };

  const syncAutoPath = (name: string, fmt: RuleProviderFormat) => {
    if (!autoPath || editingId()) return;
    const trimmed = name.trim();
    if (!trimmed) {
      pathText.set("");
      return;
    }
    const ext = fmt === "mrs" ? "mrs" : fmt === "text" ? "txt" : "yaml";
    pathText.set(`./ruleset/${trimmed}.${ext}`);
  };

  const handleNameChange = (value: string) => {
    autoNamed = false;
    nameText.set(value);
    syncAutoPath(value, format());
  };

  const handlePathChange = (value: string) => {
    autoPath = false;
    pathText.set(value);
  };

  const handleFormatChange = (nextFmt: RuleProviderFormat) => {
    format.set(nextFmt);
    syncAutoPath(nameText(), nextFmt);
  };

  const handleUrlChange = (nextUrl: string) => {
    urlText.set(nextUrl);
    if (editingId()) return;

    const cleanUrl = nextUrl.trim().split(/[?#]/)[0] ?? "";
    const lowerUrl = cleanUrl.toLowerCase();
    const rawFile = cleanUrl.split("/").pop() ?? "";
    const stem = rawFile.replace(/\.(txt|yaml|yml|mrs|list)$/i, "").trim();

    let nextFmt = format();
    if (lowerUrl.endsWith(".mrs")) {
      nextFmt = "mrs";
      format.set("mrs");
    } else if (lowerUrl.endsWith(".list")) {
      nextFmt = "text";
      format.set("text");
    } else if (
      lowerUrl.endsWith(".txt") ||
      lowerUrl.endsWith(".yaml") ||
      lowerUrl.endsWith(".yml")
    ) {
      nextFmt = "yaml";
      format.set("yaml");
    }

    if (stem && (autoNamed || !nameText().trim())) {
      autoNamed = true;
      nameText.set(stem);
      syncAutoPath(stem, nextFmt);
    }

    const lowerStem = stem.toLowerCase();
    if (lowerStem.includes("cidr") || /(^|[-_])ip($|[-_])/.test(lowerStem)) {
      behavior.set("ipcidr");
    } else if (lowerStem.includes("classical")) {
      behavior.set("classical");
    } else if (stem) {
      behavior.set("domain");
    }
  };

  const handleLoadCurrentYaml = () => {
    const formatted = formatRuleProvidersAsYaml(customRuleProviders());
    if (!formatted) return;
    yamlText.set(formatted);
    yamlMode.set("replace");
  };

  const handleSave = async () => {
    if (!editingId() && inputMode() === "yaml") {
      const raw = yamlText().trim();
      if (!raw) return;
      busy.set(true);
      try {
        const res = await api.importCustomRuleProvidersYaml(raw, yamlMode());
        animateLayout("ease");
        customRuleProviders.set(res.providers);
        showModal.set(false);
        showToast(
          t("ruleProviders.yamlImportedToast", {
            added: res.added,
            updated: res.updated,
          }),
          "success",
        );
        await Promise.all([refreshRules(), refreshMergePlan()]);
      } catch (err) {
        showToast(String(err), "error");
      } finally {
        busy.set(false);
      }
      return;
    }

    const name = nameText().trim();
    const ptype = providerType();
    const url = urlText().trim();
    const path = pathText().trim();
    if (!name) return;
    if (ptype === "http" && !url) return;
    if (ptype === "file" && !path) return;

    const interval = Math.max(60, Number.parseInt(intervalText(), 10) || 86400);
    busy.set(true);
    try {
      const res = await api.saveCustomRuleProvider({
        id: editingId() ?? undefined,
        name,
        providerType: ptype,
        url: ptype === "http" ? url : "",
        path,
        behavior: behavior(),
        format: format(),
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
      busy.set(false);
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

  return {
    showModal,
    editingId,
    inputMode,
    providerType,
    nameText,
    urlText,
    pathText,
    behavior,
    format,
    intervalText,
    yamlText,
    yamlMode,
    busy,
    openCreate,
    openEdit,
    handleNameChange,
    handlePathChange,
    handleFormatChange,
    handleUrlChange,
    handleLoadCurrentYaml,
    handleSave,
    handleToggle,
    handleDelete,
  };
}