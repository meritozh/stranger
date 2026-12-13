import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import type { DnsQueryResult, IpCheckResult, SiteProbeItem } from "../types";
import { StatusPill } from "../ui";

export function IpEndpointCard(props: {
  title: string;
  info: IpCheckResult["direct"];
  highlight?: boolean;
  wide?: boolean;
}) {
  return (
    <View
      class={`${
        props.wide ? "flex-1 min-w-[220px]" : ""
      } rounded-(--radius) border p-3.5 gap-1.5 ${
        props.highlight
          ? "border-primary/40 bg-primary/8"
          : "border-border bg-surface-elevated"
      }`}
    >
      <View class="flex-row items-center justify-between">
        <Text class="text-xs font-semibold text-foreground">{props.title}</Text>
        <Text class="text-[11px] text-muted-foreground tabular-nums">
          {props.info.latencyMs} ms
        </Text>
      </View>
      <Text
        class="text-base font-bold text-foreground tabular-nums"
        style={{ fontFamily: "Menlo" }}
      >
        {props.info.ip}
      </Text>
      <Text class="text-xs text-foreground">
        {props.info.country} · {props.info.city}
      </Text>
      <Text class="line-clamp-1 text-[11px] text-muted-foreground">
        {props.info.error
          ? t("toolbox.ipError", { err: props.info.error })
          : props.info.isp}
      </Text>
    </View>
  );
}

export function DnsResultBox(props: { result: () => DnsQueryResult }) {
  return (
    <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-2">
      <View class="flex-row items-center justify-between">
        <Text class="text-xs font-semibold text-foreground">
          {props.result().domain} ({props.result().type})
        </Text>
        <StatusPill label={`${props.result().latencyMs} ms`} tone="success" />
      </View>
      <If
        when={(props.result().response.Answer?.length ?? 0) > 0}
        else={
          <Text class="text-xs text-muted-foreground">
            {t("toolbox.dnsNoAnswer", { status: props.result().response.Status ?? 0 })}
          </Text>
        }
      >
        <View class="gap-1">
          <Each of={props.result().response.Answer ?? []} key={(a, i) => `${i}-${a.data}`}>
            {(ans) => (
              <View class="flex-row items-center justify-between gap-2 py-0.5">
                <Text class="flex-1 text-xs text-foreground" style={{ fontFamily: "Menlo" }}>
                  {ans().data ?? "-"}
                </Text>
                <Text class="text-[11px] text-muted-foreground tabular-nums">
                  TTL {ans().TTL ?? 0}s
                </Text>
              </View>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}

export function SiteProbeCard(props: {
  item: () => SiteProbeItem;
  layout: "desktop" | "mobile";
}) {
  return (
    <View
      class={`${
        props.layout === "desktop" ? "w-[48%] md:w-[31.8%]" : "flex-1 min-w-0"
      } rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1.5`}
    >
      <View class="flex-row items-center justify-between gap-2">
        <Text class="flex-1 min-w-0 line-clamp-1 text-[13px] font-semibold text-foreground">
          {props.item().name}
        </Text>
        <StatusPill
          label={props.item().ok ? `${props.item().latencyMs} ms` : t("status.failed")}
          tone={
            !props.item().ok
              ? "destructive"
              : props.item().latencyMs < 350
                ? "success"
                : "warning"
          }
        />
      </View>
      <Text class="line-clamp-1 text-[11px] text-muted-foreground">
        {props.item().category} ·{" "}
        {props.item().ok
          ? `HTTP ${props.item().status}`
          : props.item().error ?? t("status.unreachable")}
      </Text>
    </View>
  );
}
