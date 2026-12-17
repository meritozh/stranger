import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import type { RuleProviderItem } from "../types";
import { ActionButton, Card, Divider, SectionHeader } from "../ui";

export function RuleProvidersCard(props: {
  providers: () => RuleProviderItem[];
  updatingName: () => string | null;
  onUpdateProvider: (name: string) => void;
}) {
  return (
    <If when={props.providers().length > 0}>
      <Card>
        <SectionHeader title={t("rules.providersTitle", { count: props.providers().length })} />
        <View>
          <Each of={props.providers()} key={(p) => p.name}>
            {(p, idx) => (
              <View>
                <If when={idx() > 0}>
                  <Divider />
                </If>
                <View class="flex-row items-center justify-between py-2.5">
                  <View class="gap-0.5 flex-1 min-w-0 pr-2">
                    <Text class="line-clamp-1 text-[13px] font-semibold text-foreground">
                      {p().name}
                    </Text>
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
                    busy={props.updatingName() === p().name}
                    onPress={() => props.onUpdateProvider(p().name)}
                  />
                </View>
              </View>
            )}
          </Each>
        </View>
      </Card>
    </If>
  );
}
