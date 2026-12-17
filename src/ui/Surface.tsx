import { platform, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Progress as BaseProgress } from "nsh/base";
import { ActionButton } from "./Button";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";

export function Card(props: { class?: string; children?: JSX.Element }) {
  return (
    <View
      class={`rounded-(--radius-card) border border-border bg-card p-4 ${props.class ?? ""}`}
    >
      {props.children}
    </View>
  );
}

export function Divider() {
  return <View class="h-px w-full bg-border" />;
}

export function SectionHeader(props: {
  title: string;
  subtitle?: string;
  right?: JSX.Element;
  stackRightOnMobile?: boolean;
}) {
  return (
    <If
      when={!platform.desktop && props.stackRightOnMobile && props.right}
      else={
        <View
          class={`flex-row ${
            props.subtitle ? "items-start" : "items-center"
          } justify-between gap-3 mb-3`}
        >
          <View class="flex-1 min-w-0 gap-0.5">
            <Text role="header" class="text-[14px] font-semibold text-foreground">
              {props.title}
            </Text>
            <If when={props.subtitle}>
              <Text class="text-xs text-muted-foreground">{props.subtitle}</Text>
            </If>
          </View>
          <If when={props.right}>{props.right}</If>
        </View>
      }
    >
      <View class="gap-2.5 mb-3">
        <View class="gap-0.5">
          <Text role="header" class="text-[14px] font-semibold text-foreground">
            {props.title}
          </Text>
          <If when={props.subtitle}>
            <Text class="text-xs text-muted-foreground">{props.subtitle}</Text>
          </If>
        </View>
        <View class="flex-row items-center gap-2 flex-wrap">{props.right}</View>
      </View>
    </If>
  );
}

export function StatusPill(props: {
  label: string;
  tone?: "success" | "primary" | "warning" | "destructive" | "neutral";
}) {
  const palette = () => {
    switch (props.tone ?? "neutral") {
      case "success":
        return { wrap: "bg-success/14", dot: "bg-success", text: "text-success" };
      case "primary":
        return { wrap: "bg-primary/14", dot: "bg-primary", text: "text-primary" };
      case "warning":
        return { wrap: "bg-warning/14", dot: "bg-warning", text: "text-warning" };
      case "destructive":
        return { wrap: "bg-destructive/14", dot: "bg-destructive", text: "text-destructive" };
      default:
        return { wrap: "bg-muted", dot: "bg-muted-foreground/60", text: "text-muted-foreground" };
    }
  };

  return (
    <View class={`flex-row items-center gap-1.5 rounded-full px-2.5 py-0.5 ${palette().wrap}`}>
      <View class={`size-1.5 rounded-full ${palette().dot}`} />
      <Text class={`text-[11px] font-medium ${palette().text}`}>{props.label}</Text>
    </View>
  );
}

export function MetricTile(props: {
  label: string;
  value: string;
  sub?: string;
  icon: IconName;
}) {
  return (
    <View
      class={`${
        platform.desktop ? "flex-1 min-w-[140px]" : "flex-1 min-w-0"
      } rounded-(--radius-card) border border-border bg-card p-3.5 gap-1.5`}
    >
      <View class="flex-row items-center justify-between gap-2">
        <Text class="flex-1 line-clamp-1 text-xs font-medium text-muted-foreground">
          {props.label}
        </Text>
        <Icon name={props.icon} size={14} tone="muted" />
      </View>
      <Text class="line-clamp-1 text-xl font-bold text-foreground tabular-nums">
        {props.value}
      </Text>
      <If when={props.sub}>
        <Text class="line-clamp-1 text-xs text-muted-foreground tabular-nums">{props.sub}</Text>
      </If>
    </View>
  );
}

export function ProgressBar(props: { value: number; accessibilityLabel?: string }) {
  return (
    <BaseProgress
      value={props.value}
      accessibilityLabel={props.accessibilityLabel}
      trackClass="h-1.5 w-full rounded-full bg-muted overflow-hidden"
      indicatorClass="h-full rounded-full bg-primary"
    />
  );
}

export function DetailRow(props: { label: string; value: string }) {
  return (
    <View class={`flex-row items-center justify-between gap-3 ${platform.desktop ? "py-1" : "py-1.5"}`}>
      <Text class={`${platform.desktop ? "text-xs" : "text-[13px]"} text-muted-foreground`}>
        {props.label}
      </Text>
      <Text
        class={`flex-1 text-right ${
          platform.desktop ? "text-xs" : "text-[13px]"
        } font-medium text-foreground`}
      >
        {props.value}
      </Text>
    </View>
  );
}

export function EmptyState(props: {
  icon?: IconName;
  title: string;
  description: string;
  actionLabel?: string;
  actionDisabled?: boolean;
  actionBusy?: boolean;
  onAction?: () => void;
}) {
  return (
    <View class="items-center justify-center rounded-(--radius-card) border border-dashed border-border bg-card/60 py-10 px-6 gap-2.5">
      <If when={props.icon}>
        <View class="size-10 rounded-full bg-muted items-center justify-center mb-1">
          <Icon name={props.icon!} size={18} tone="muted" />
        </View>
      </If>
      <Text class="text-[14px] font-semibold text-foreground">{props.title}</Text>
      <Text class="text-xs text-center text-muted-foreground max-w-sm">
        {props.description}
      </Text>
      <If when={props.actionLabel && props.onAction}>
        <View class="pt-1">
          <ActionButton
            label={props.actionLabel!}
            variant="primary"
            size="sm"
            disabled={props.actionDisabled}
            busy={props.actionBusy}
            onPress={props.onAction}
          />
        </View>
      </If>
    </View>
  );
}