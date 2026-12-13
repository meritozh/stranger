import { safeAreaInsets, Scroll, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { CustomRulesCard } from "../../components/CustomRulesCard";
import { RuleProvidersCard } from "../../components/RuleProvidersCard";
import { RuleTesterCard } from "../../components/RuleTesterCard";
import {
  createRulesController,
  ruleProxyTone,
  type RuleTypeFilter,
} from "../../features/rules";
import { rules, rulesSource } from "../../store/appStore";
import {
  Card,
  EmptyState,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SelectField,
  StatusPill,
  TextField,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

export function RulesPage() {
  const insets = safeAreaInsets();
  const ctrl = createRulesController();

  return (
    <NavPage
      title={t("nav.rules")}
      headerLargeTitle={false}
      popOnSwipe
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <Scroll
        class="flex-1 bg-background"
        keyboardDismissMode="on-drag"
        contentClass="px-4 pt-2 gap-4"
        contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
        scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
      >
        <CustomRulesCard ctrl={ctrl} />

        <RuleTesterCard
          testDomain={ctrl.testDomain}
          onChangeDomain={(v) => ctrl.testDomain.set(v)}
          matchedRule={ctrl.matchedRule}
        />

        <RuleProvidersCard
          providers={ctrl.providers}
          updatingName={ctrl.updatingProvider}
          onUpdateProvider={(name) => void ctrl.handleUpdateProvider(name)}
        />

        <Card class="p-3.5 gap-3">
          <View class="gap-2.5">
            <TextField
              search
              returnKeyType="search"
              value={ctrl.search()}
              onChange={(v) => ctrl.search.set(v)}
              placeholder={t("rules.searchPlaceholder", { count: rules().length })}
            />
            <View class="flex-row items-center justify-between gap-2">
              <SelectField<RuleTypeFilter>
                compact
                options={[
                  { value: "ALL", label: t("rules.typeAll") },
                  { value: "DOMAIN", label: t("rules.typeDomain") },
                  { value: "IP", label: t("rules.typeIp") },
                  { value: "RULE-SET", label: t("rules.typeRuleSet") },
                  { value: "MATCH", label: t("rules.typeMatch") },
                ]}
                value={ctrl.typeFilter}
                onChange={(v) => ctrl.typeFilter.set(v)}
                class="flex-1 min-w-0"
                widthClass="w-full"
              />
              <StatusPill
                label={
                  rulesSource() === "live"
                    ? t("proxies.sourceLive")
                    : t("proxies.sourceConfig")
                }
                tone={rulesSource() === "live" ? "success" : "primary"}
              />
            </View>
          </View>
        </Card>

        <If
          when={ctrl.filteredRules().length > 0}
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
              <Each of={ctrl.filteredRules()} key={(r, i) => `${i}-${r.type}-${r.payload}`}>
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
                    <StatusPill label={r().proxy} tone={ruleProxyTone(r().proxy)} />
                  </View>
                )}
              </Each>
            </View>
          </Card>
        </If>
      </Scroll>
    </NavPage>
  );
}
