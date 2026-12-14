import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatBytes, formatExpireDate } from "../api/native";
import { normalizeProviderSubInfo } from "../features/dashboard";
import type { ProxyProviderItem } from "../types";
import { ActionButton, Card, SectionHeader } from "../ui";

export function ProxyProvidersCard(props: {
  providers: () => ProxyProviderItem[];
  updatingName: () => string | null;
  onUpdateProvider: (name: string) => void;
}) {
  return (
    <If when={props.providers().length > 0}>
      <Card>
        <SectionHeader title={t("proxies.providersTitle")} />
        <View class="gap-2">
          <Each of={props.providers()} key={(p) => p.name}>
            {(p) => {
              const subInfo = () => normalizeProviderSubInfo(p().subscriptionInfo);
              return (
                <View class="flex-row items-center justify-between rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5">
                  <View class="gap-0.5 flex-1 min-w-0 pr-2">
                    <Text class="line-clamp-1 text-[13px] font-semibold text-foreground">
                      {p().name}
                    </Text>
                    <Text class="text-xs text-muted-foreground">
                      {t("proxies.providerMeta", {
                        count: p().proxies?.length ?? 0,
                        vehicle: p().vehicleType ?? "HTTP",
                      })}
                    </Text>
                    <If when={subInfo() && subInfo()!.total > 0}>
                      <Text class="text-[11px] text-muted-foreground tabular-nums">
                        {t("dashboard.subUsage", {
                          used: formatBytes(subInfo()!.upload + subInfo()!.download),
                          total: formatBytes(subInfo()!.total),
                        })}
                        {" · "}
                        {t("dashboard.expireAt", {
                          date: formatExpireDate(subInfo()!.expire),
                        })}
                      </Text>
                    </If>
                  </View>
                  <ActionButton
                    label={t("common.update")}
                    icon="refresh"
                    size="sm"
                    busy={props.updatingName() === p().name}
                    onPress={() => props.onUpdateProvider(p().name)}
                  />
                </View>
              );
            }}
          </Each>
        </View>
      </Card>
    </If>
  );
}