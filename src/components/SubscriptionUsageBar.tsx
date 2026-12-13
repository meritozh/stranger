import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatBytes, formatExpireDate } from "../api/native";
import type { SubscriptionInfo } from "../types";
import { ProgressBar } from "../ui";

export function SubscriptionUsageBar(props: {
  label?: string;
  info: SubscriptionInfo;
  pct: number;
}) {
  const used = () => props.info.upload + props.info.download;
  return (
    <View class="rounded-(--radius) bg-surface-elevated border border-border p-3 gap-2">
      <If when={props.label}>
        <Text class="line-clamp-1 text-xs font-semibold text-foreground">{props.label}</Text>
      </If>
      <View class="flex-row items-center justify-between gap-2">
        <Text class="text-xs font-medium text-foreground tabular-nums">
          {t("dashboard.subUsage", {
            used: formatBytes(used()),
            total: formatBytes(props.info.total),
          })}
        </Text>
        <Text class="text-xs text-muted-foreground">
          {t("dashboard.expireAt", { date: formatExpireDate(props.info.expire) })}
        </Text>
      </View>
      <ProgressBar value={props.pct} accessibilityLabel={t("dashboard.subProgressA11y")} />
    </View>
  );
}
