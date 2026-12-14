import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatBytes, formatExpireDate } from "../api/native";
import type { SubscriptionInfo } from "../types";
import { ProgressBar, StatusPill } from "../ui";

export function SubscriptionUsageBar(props: {
  label?: string;
  badge?: string;
  info: SubscriptionInfo | null;
  pct: number;
  meta?: string;
}) {
  const hasQuota = () => Boolean(props.info && props.info.total > 0);
  const used = () => (props.info ? props.info.upload + props.info.download : 0);

  return (
    <View class="rounded-(--radius) bg-surface-elevated border border-border p-3 gap-2">
      <If when={props.label}>
        <View class="flex-row items-center justify-between gap-2">
          <Text class="flex-1 min-w-0 line-clamp-1 text-xs font-semibold text-foreground">
            {props.label}
          </Text>
          <If when={props.badge}>
            {(b) => <StatusPill label={b()} tone="neutral" />}
          </If>
        </View>
      </If>

      <If
        when={hasQuota()}
        else={
          <View class="flex-row items-center justify-between gap-2">
            <Text class="flex-1 min-w-0 line-clamp-1 text-xs text-muted-foreground tabular-nums">
              {props.info && used() > 0
                ? t("dashboard.subUsedOnly", { used: formatBytes(used()) })
                : (props.meta ?? t("dashboard.subNoQuota"))}
            </Text>
            <If when={props.info && props.info.expire > 0}>
              <Text class="text-xs text-muted-foreground">
                {t("dashboard.expireAt", { date: formatExpireDate(props.info!.expire) })}
              </Text>
            </If>
          </View>
        }
      >
        <View class="gap-2">
          <View class="flex-row items-center justify-between gap-2">
            <Text class="text-xs font-medium text-foreground tabular-nums">
              {t("dashboard.subUsage", {
                used: formatBytes(used()),
                total: formatBytes(props.info!.total),
              })}
            </Text>
            <Text class="text-xs text-muted-foreground">
              {t("dashboard.expireAt", { date: formatExpireDate(props.info!.expire) })}
            </Text>
          </View>
          <ProgressBar value={props.pct} accessibilityLabel={t("dashboard.subProgressA11y")} />
        </View>
      </If>
    </View>
  );
}