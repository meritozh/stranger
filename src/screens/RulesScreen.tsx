import { computed, platform, safeAreaInsets, Scroll, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import {
  customRules,
  isProcessRuleType,
  openQuickRuleModal,
  refreshRules,
  ruleProviders,
  rules,
  rulesSource,
  showToast,
  supportsProcessRouting,
} from "../store/appStore";
import type { RuleItem } from "../types";
import {
  ActionButton,
  animateLayout,
  Card,
  EmptyState,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SectionHeader,
  SelectField,
  StatusPill,
  TextField,
  ToggleSwitch,
} from "../ui";

type TypeFilter = "ALL" | "DOMAIN" | "IP" | "RULE-SET" | "MATCH";

function matchDomainAgainstRules(domain: string, list: RuleItem[]): RuleItem | null {
  const target = domain.trim().toLowerCase();
  if (!target) return null;
  for (const r of list) {
    const ty = r.type.toUpperCase();
    const p = (r.payload || "").toLowerCase();
    if (ty === "DOMAIN" && target === p) return r;
    if (ty === "DOMAIN-SUFFIX" && (target === p || target.endsWith(`.${p}`))) return r;
    if (ty === "DOMAIN-KEYWORD" && p && target.includes(p)) return r;
    if (ty === "MATCH") return r;
  }
  return null;
}

export function RulesScreen() {
  const insets = safeAreaInsets();
  const search = signal("");
  const typeFilter = signal<TypeFilter>("ALL");
  const testDomain = signal("");
  const updatingProvider = signal<string | null>(null);

  const providers = computed(() => Object.values(ruleProviders()));

  const filteredRules = computed(() => {
    const q = search().trim().toLowerCase();
    const tf = typeFilter();
    return rules()
      .filter((r) => {
        const upper = r.type.toUpperCase();
        if (tf === "DOMAIN" && !upper.includes("DOMAIN")) return false;
        if (tf === "IP" && !upper.includes("IP") && !upper.includes("GEOIP")) return false;
        if (tf === "RULE-SET" && !upper.includes("RULE-SET")) return false;
        if (tf === "MATCH" && upper !== "MATCH") return false;
        if (q) {
          const hay = `${r.type} ${r.payload} ${r.proxy}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice(0, 200);
  });

  const matchedRule = computed(() => matchDomainAgainstRules(testDomain(), rules()));

  const handleUpdateProvider = async (name: string) => {
    updatingProvider.set(name);
    try {
      await api.updateRuleProvider(name);
      await refreshRules();
      showToast(t("toast.ruleProviderUpdated", { name }), "success");
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      updatingProvider.set(null);
    }
  };

  const proxyTone = (proxy: string): "success" | "destructive" | "primary" => {
    const p = proxy.toUpperCase();
    if (p === "DIRECT") return "success";
    if (p === "REJECT" || p === "REJECT-DROP") return "destructive";
    return "primary";
  };

  const handleToggleCustomRule = async (id: string, enabled: boolean) => {
    try {
      const res = await api.toggleCustomRule(id, enabled);
      customRules.set(res.rules);
      await refreshRules();
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleMoveCustomRule = async (id: string, direction: "up" | "down") => {
    try {
      const res = await api.moveCustomRule(id, direction);
      animateLayout("ease");
      customRules.set(res.rules);
      await refreshRules();
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleDeleteCustomRule = async (id: string) => {
    try {
      const res = await api.deleteCustomRule(id);
      animateLayout("ease");
      customRules.set(res.rules);
      showToast(t("customRules.deletedToast"), "info");
      await refreshRules();
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return (
    <Scroll
      class="flex-1"
      keyboardDismissMode="on-drag"
      contentClass={`${platform.desktop ? "px-6 pb-10" : "px-4"} pt-2 gap-4`}
      contentStyle={
        platform.desktop ? undefined : { paddingBottom: mobileScrollBottomPadding(insets().bottom) }
      }
      scrollbarInset={
        platform.desktop ? undefined : { bottom: mobileScrollbarBottomInset(insets().bottom) }
      }
    >
      {/* Visual Custom Routing Rules (highest priority, zero YAML required!) */}
      <Card class="gap-3">
        <SectionHeader
          title={t("customRules.sectionTitle", { count: customRules().length })}
          subtitle={
            supportsProcessRouting
              ? t("customRules.sectionSub")
              : t("customRules.sectionSubHostOnly")
          }
          right={
            <ActionButton
              label={t("customRules.addRule")}
              icon="plus"
              variant="primary"
              size="sm"
              onPress={() =>
                openQuickRuleModal({
                  ruleType: "DOMAIN-SUFFIX",
                  payload: "",
                })
              }
            />
          }
        />

        <If
          when={customRules().length > 0}
          else={
            <Text class="text-xs text-muted-foreground py-1">
              {supportsProcessRouting
                ? t("customRules.emptyHint")
                : t("customRules.emptyHintHostOnly")}
            </Text>
          }
        >
          <View class="gap-2">
            <Each of={customRules()} key={(r) => r.id}>
              {(r, idx) => {
                const isUnsupported = () =>
                  !supportsProcessRouting && isProcessRuleType(r().ruleType);
                return (
                <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-2">
                  <View class="flex-row items-center justify-between gap-3">
                    <View class="flex-1 gap-0.5">
                      <View class="flex-row items-center gap-2 flex-wrap">
                        <StatusPill label={r().ruleType} tone="neutral" />
                        <Text class="text-xs font-semibold text-foreground">
                          {r().payload}
                        </Text>
                        <StatusPill
                          label={r().target}
                          tone={proxyTone(r().target)}
                        />
                        <If when={isUnsupported()}>
                          <StatusPill
                            label={t("customRules.unsupportedOnDevice")}
                            tone="warning"
                          />
                        </If>
                      </View>
                      <If when={r().note}>
                        <Text class="text-[11px] text-muted-foreground">{r().note}</Text>
                      </If>
                    </View>
                    <ToggleSwitch
                      checked={r().enabled}
                      disabled={isUnsupported()}
                      accessibilityLabel={r().payload}
                      onChange={(checked) => void handleToggleCustomRule(r().id, checked)}
                    />
                  </View>

                  <View class="flex-row items-center gap-2 flex-wrap">
                    <If when={idx() > 0}>
                      <ActionButton
                        label={t("common.moveUp")}
                        size="sm"
                        onPress={() => void handleMoveCustomRule(r().id, "up")}
                      />
                    </If>
                    <If when={idx() + 1 < customRules().length}>
                      <ActionButton
                        label={t("common.moveDown")}
                        size="sm"
                        onPress={() => void handleMoveCustomRule(r().id, "down")}
                      />
                    </If>
                    <ActionButton
                      label={t("common.delete")}
                      variant="danger"
                      size="sm"
                      onPress={() => void handleDeleteCustomRule(r().id)}
                    />
                  </View>
                </View>
                );
              }}
            </Each>
          </View>
        </If>
      </Card>

      <Card class="gap-3">
        <SectionHeader
          title={t("rules.testerTitle")}
          subtitle={t("rules.testerSub")}
        />
        <TextField
          value={testDomain()}
          onChange={(v) => testDomain.set(v)}
          placeholder={t("rules.testerPlaceholder")}
          keyboardType="url"
          returnKeyType="search"
        />
        <If when={testDomain().trim().length > 0}>
          <If
            when={matchedRule()}
            else={
              <Text class="text-xs text-muted-foreground">{t("rules.noMatch")}</Text>
            }
          >
            {(m) => (
              <View class="flex-row items-center justify-between rounded-(--radius) border border-primary/30 bg-primary/10 px-3 py-2.5">
                <View class="flex-1 gap-0.5">
                  <Text class="text-xs font-semibold text-foreground">
                    {t("rules.matchedPrefix", {
                      rule: `${m().type}${m().payload ? ` · ${m().payload}` : ""}`,
                    })}
                  </Text>
                  <Text class="text-[11px] text-muted-foreground">
                    {t("rules.matchedDomain", { domain: testDomain().trim() })}
                  </Text>
                </View>
                <StatusPill label={m().proxy} tone={proxyTone(m().proxy)} />
              </View>
            )}
          </If>
        </If>
      </Card>

      <If when={providers().length > 0}>
        <Card>
          <SectionHeader title={t("rules.providersTitle", { count: providers().length })} />
          <View class="gap-2">
            <Each of={providers()} key={(p) => p.name}>
              {(p) => (
                <View class="flex-row items-center justify-between rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5">
                  <View class="gap-0.5">
                    <Text class="text-[13px] font-semibold text-foreground">{p().name}</Text>
                    <Text class="text-xs text-muted-foreground">
                      {t("rules.providerMeta", {
                        behavior: p().behavior ?? "classical",
                        count: p().ruleCount ?? 0,
                      })}
                    </Text>
                  </View>
                  <ActionButton
                    label={t("common.update")}
                    icon="refresh"
                    size="sm"
                    busy={updatingProvider() === p().name}
                    onPress={() => void handleUpdateProvider(p().name)}
                  />
                </View>
              )}
            </Each>
          </View>
        </Card>
      </If>

      <Card class="p-3.5 gap-3">
        <If
          when={platform.desktop}
          else={
            <View class="gap-2.5">
              <TextField
                search
                returnKeyType="search"
                value={search()}
                onChange={(v) => search.set(v)}
                placeholder={t("rules.searchPlaceholder", { count: rules().length })}
              />
              <View class="flex-row items-center justify-between gap-2">
                <SelectField<TypeFilter>
                  compact
                  options={[
                    { value: "ALL", label: t("rules.typeAll") },
                    { value: "DOMAIN", label: t("rules.typeDomain") },
                    { value: "IP", label: t("rules.typeIp") },
                    { value: "RULE-SET", label: t("rules.typeRuleSet") },
                    { value: "MATCH", label: t("rules.typeMatch") },
                  ]}
                  value={typeFilter}
                  onChange={(v) => typeFilter.set(v)}
                  class="flex-1 min-w-0"
                  widthClass="w-full"
                />
                <StatusPill
                  label={rulesSource() === "live" ? t("proxies.sourceLive") : t("proxies.sourceConfig")}
                  tone={rulesSource() === "live" ? "success" : "primary"}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row items-center gap-2 flex-wrap">
            <TextField
              search
              value={search()}
              onChange={(v) => search.set(v)}
              placeholder={t("rules.searchPlaceholder", { count: rules().length })}
              class="flex-1 min-w-[160px]"
            />
            <StatusPill
              label={rulesSource() === "live" ? t("proxies.sourceLive") : t("proxies.sourceConfig")}
              tone={rulesSource() === "live" ? "success" : "primary"}
            />
            <SelectField<TypeFilter>
              compact
              options={[
                { value: "ALL", label: t("rules.typeAll") },
                { value: "DOMAIN", label: t("rules.typeDomain") },
                { value: "IP", label: t("rules.typeIp") },
                { value: "RULE-SET", label: t("rules.typeRuleSet") },
                { value: "MATCH", label: t("rules.typeMatch") },
              ]}
              value={typeFilter}
              onChange={(v) => typeFilter.set(v)}
              widthClass="w-32"
            />
            <ActionButton
              label={t("common.refresh")}
              icon="refresh"
              size="sm"
              onPress={() => void refreshRules()}
            />
          </View>
        </If>
      </Card>

      <If
        when={filteredRules().length > 0}
        else={
          <EmptyState
            icon="filter"
            title={t("rules.emptyTitle")}
            description={t("rules.emptyDesc")}
          />
        }
      >
        <Card class="p-0 overflow-hidden">
          <View>
            <Each of={filteredRules()} key={(r, i) => `${i}-${r.type}-${r.payload}`}>
              {(r) => (
                <View class="flex-row items-center justify-between gap-3 px-4 py-3 border-b border-border">
                  <View class="flex-1 min-w-0 gap-0.5">
                    <Text class="line-clamp-1 text-xs font-semibold text-foreground">
                      {r().payload || t("rules.globalFallback")}
                    </Text>
                    <Text class="text-[11px] text-muted-foreground">
                      {r().type}
                      {r().size ? ` · ${t("rules.ruleItemsCount", { count: r().size! })}` : ""}
                    </Text>
                  </View>
                  <StatusPill label={r().proxy} tone={proxyTone(r().proxy)} />
                </View>
              )}
            </Each>
          </View>
        </Card>
      </If>
    </Scroll>
  );
}