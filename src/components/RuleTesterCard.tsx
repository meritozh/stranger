import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { ruleProxyTone } from "../features/rules";
import type { RuleItem } from "../types";
import { Card, SectionHeader, StatusPill, TextField } from "../ui";

export function RuleTesterCard(props: {
  testDomain: () => string;
  onChangeDomain: (v: string) => void;
  matchedRule: () => RuleItem | null;
}) {
  return (
    <Card class="gap-3">
      <SectionHeader title={t("rules.testerTitle")} subtitle={t("rules.testerSub")} />
      <TextField
        value={props.testDomain()}
        onChange={props.onChangeDomain}
        placeholder={t("rules.testerPlaceholder")}
        keyboardType="url"
        returnKeyType="search"
      />
      <If when={props.testDomain().trim().length > 0}>
        <If
          when={props.matchedRule()}
          else={<Text class="text-xs text-muted-foreground">{t("rules.noMatch")}</Text>}
        >
          {(m) => (
            <View class="flex-row items-center justify-between rounded-(--radius) border border-primary/30 bg-primary/10 px-3 py-2.5">
              <View class="flex-1 gap-0.5 pr-2">
                <Text class="text-xs font-semibold text-foreground">
                  {t("rules.matchedPrefix", {
                    rule: `${m().type}${m().payload ? ` · ${m().payload}` : ""}`,
                  })}
                </Text>
                <Text class="text-[11px] text-muted-foreground">
                  {t("rules.matchedDomain", { domain: props.testDomain().trim() })}
                </Text>
              </View>
              <StatusPill label={m().proxy} tone={ruleProxyTone(m().proxy)} />
            </View>
          )}
        </If>
      </If>
    </Card>
  );
}
