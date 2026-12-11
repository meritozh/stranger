import { colorScheme, Text, View } from "nsh";
import type { JSX, ViewStyle } from "nsh";
import { Button, Switch } from "nsh/base";
import { toastNotice } from "../store/appStore";

export const GLASS_REGULAR_STYLE: ViewStyle = {
  glassEffect: "regular",
  backdropFilter: "blur(24px)",
};

export const GLASS_CLEAR_STYLE: ViewStyle = {
  glassEffect: "clear",
  backdropFilter: "blur(18px)",
};

export const GLASS_INTERACTIVE_STYLE: ViewStyle = {
  glassEffect: "regular interactive",
  backdropFilter: "blur(20px)",
};

export const INPUT_WELL_CLASS =
  "rounded-xl bg-black/[0.045] dark:bg-white/[0.08] border border-black/[0.07] dark:border-white/[0.1] px-3 py-2 text-sm text-neutral-900 dark:text-neutral-100";

export const GLASS_DIALOG_CLASS =
  "w-full rounded-[22px] border border-white/50 dark:border-white/15 bg-white/75 dark:bg-neutral-900/75 p-5 gap-4";

export function Card(props: {
  class?: string;
  glass?: boolean;
  children?: JSX.Element;
}) {
  return (
    <View
      style={props.glass ? GLASS_REGULAR_STYLE : undefined}
      class={
        props.glass
          ? `rounded-[20px] border border-white/55 dark:border-white/[0.12] bg-white/55 dark:bg-white/[0.07] p-4 ${props.class ?? ""}`
          : `rounded-[18px] border border-black/[0.06] dark:border-white/[0.09] bg-white/75 dark:bg-white/[0.06] p-4 ${props.class ?? ""}`
      }
    >
      {props.children}
    </View>
  );
}

export function SectionHeader(props: {
  title: string;
  subtitle?: string;
  right?: JSX.Element;
}) {
  return (
    <View class="flex-row items-center justify-between gap-3 mb-3">
      <View class="flex-1 gap-0.5">
        <Text class="text-[15px] font-semibold text-neutral-900 dark:text-neutral-50">
          {props.title}
        </Text>
        <If when={props.subtitle}>
          <Text class="text-xs text-neutral-500 dark:text-neutral-400">
            {props.subtitle}
          </Text>
        </If>
      </View>
      <If when={props.right}>{props.right}</If>
    </View>
  );
}

export function StatusPill(props: {
  label: string;
  tone?: "emerald" | "blue" | "amber" | "rose" | "slate";
}) {
  const palette = () => {
    switch (props.tone ?? "slate") {
      case "emerald":
        return {
          wrap: "bg-emerald-500/14 border-emerald-500/25",
          dot: "bg-emerald-500",
          text: "text-emerald-700 dark:text-emerald-300",
        };
      case "blue":
        return {
          wrap: "bg-stash-500/14 border-stash-500/25",
          dot: "bg-stash-500",
          text: "text-stash-600 dark:text-stash-400",
        };
      case "amber":
        return {
          wrap: "bg-amber-500/14 border-amber-500/25",
          dot: "bg-amber-500",
          text: "text-amber-700 dark:text-amber-300",
        };
      case "rose":
        return {
          wrap: "bg-rose-500/14 border-rose-500/25",
          dot: "bg-rose-500",
          text: "text-rose-700 dark:text-rose-300",
        };
      default:
        return {
          wrap: "bg-black/[0.05] dark:bg-white/[0.08] border-black/[0.07] dark:border-white/[0.1]",
          dot: "bg-neutral-400",
          text: "text-neutral-600 dark:text-neutral-300",
        };
    }
  };

  return (
    <View class={`flex-row items-center gap-1.5 rounded-full border px-2.5 py-1 ${palette().wrap}`}>
      <View class={`size-1.5 rounded-full ${palette().dot}`} />
      <Text class={`text-[11px] font-semibold ${palette().text}`}>{props.label}</Text>
    </View>
  );
}

export function ActionButton(props: {
  label: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
}) {
  const glassStyle = (): ViewStyle | undefined => {
    const v = props.variant ?? "secondary";
    if (v === "ghost") return undefined;
    if (v === "primary") {
      return {
        glassEffect: "regular interactive",
        glassTintColor: "#007aff",
        backdropFilter: "blur(16px)",
      };
    }
    if (v === "danger") {
      return {
        glassEffect: "regular interactive",
        glassTintColor: "rgba(255, 59, 48, 0.16)",
        backdropFilter: "blur(16px)",
      };
    }
    return {
      glassEffect: "regular interactive",
      backdropFilter: "blur(16px)",
    };
  };

  const cls = () => {
    const pad = props.size === "sm" ? "px-3.5 py-1.5 rounded-full" : "px-4.5 py-2 rounded-full";
    switch (props.variant ?? "secondary") {
      case "primary":
        return `${pad} bg-stash-500/90 active:opacity-80 disabled:opacity-50`;
      case "danger":
        return `${pad} bg-rose-500/12 border border-rose-500/25 active:opacity-75 disabled:opacity-50`;
      case "ghost":
        return `${pad} bg-transparent hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:opacity-70 disabled:opacity-50`;
      default:
        return `${pad} bg-white/65 dark:bg-white/[0.1] border border-black/[0.08] dark:border-white/[0.14] active:opacity-75 disabled:opacity-50`;
    }
  };

  const txtCls = () => {
    const sz = props.size === "sm" ? "text-xs" : "text-[13px]";
    switch (props.variant ?? "secondary") {
      case "primary":
        return `${sz} font-semibold text-white`;
      case "danger":
        return `${sz} font-semibold text-rose-600 dark:text-rose-400`;
      default:
        return `${sz} font-medium text-neutral-800 dark:text-neutral-100`;
    }
  };

  return (
    <Button
      disabled={props.disabled || props.busy}
      busy={props.busy}
      onPress={props.onPress}
      style={glassStyle()}
      class={`items-center justify-center ${cls()}`}
    >
      <Text class={txtCls()}>{props.busy ? `${props.label}…` : props.label}</Text>
    </Button>
  );
}

export function SegmentedControl<T extends string>(props: {
  options: Array<{ value: T; label: string }>;
  value: () => T;
  onChange: (value: T) => void;
}) {
  return (
    <View
      style={GLASS_CLEAR_STYLE}
      class="flex-row rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.06] dark:border-white/[0.08] p-1 gap-1"
    >
      <Each of={props.options} key={(o) => o.value}>
        {(opt) => {
          const active = () => props.value() === opt().value;
          return (
            <Button
              selected={active()}
              onPress={() => props.onChange(opt().value)}
              style={
                active()
                  ? {
                      glassEffect: "regular",
                      backdropFilter: "blur(16px)",
                    }
                  : undefined
              }
              class={`flex-1 items-center justify-center rounded-full py-1.5 px-3 ${
                active()
                  ? "bg-white/90 dark:bg-white/[0.18] border border-black/[0.06] dark:border-white/[0.14]"
                  : "bg-transparent hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
              }`}
            >
              <Text
                class={`text-xs font-semibold ${
                  active()
                    ? "text-neutral-950 dark:text-white"
                    : "text-neutral-600 dark:text-neutral-400"
                }`}
              >
                {opt().label}
              </Text>
            </Button>
          );
        }}
      </Each>
    </View>
  );
}

export function ToggleRow(props: {
  title: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  extra?: JSX.Element;
}) {
  return (
    <View class="flex-row items-center justify-between gap-3 py-2.5">
      <View class="flex-1 gap-0.5">
        <View class="flex-row items-center gap-2">
          <Text class="text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
            {props.title}
          </Text>
          <If when={props.extra}>{props.extra}</If>
        </View>
        <If when={props.description}>
          <Text class="text-xs text-neutral-500 dark:text-neutral-400">
            {props.description}
          </Text>
        </If>
      </View>
      <Switch
        checked={props.checked}
        disabled={props.disabled}
        onChange={({ checked }) => props.onChange(checked)}
        trackClass="w-11 h-6 rounded-full bg-black/[0.15] dark:bg-white/[0.18] checked:bg-emerald-500 p-0.5 justify-center"
        thumbClass="size-5 rounded-full bg-white checked:translate-x-5"
      />
    </View>
  );
}

export function MetricTile(props: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <View
      style={GLASS_CLEAR_STYLE}
      class="flex-1 min-w-[135px] rounded-[18px] border border-black/[0.06] dark:border-white/[0.09] bg-white/70 dark:bg-white/[0.06] p-3.5 gap-1"
    >
      <View class="flex-row items-center gap-1.5">
        <View class={`size-2 rounded-full ${props.accent ?? "bg-stash-500"}`} />
        <Text class="text-xs font-medium text-neutral-500 dark:text-neutral-400">
          {props.label}
        </Text>
      </View>
      <Text class="text-xl font-bold text-neutral-950 dark:text-white tabular-nums">
        {props.value}
      </Text>
      <If when={props.sub}>
        <Text class="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
          {props.sub}
        </Text>
      </If>
    </View>
  );
}

export function EmptyState(props: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View class="items-center justify-center rounded-[20px] border border-dashed border-black/[0.12] dark:border-white/[0.14] bg-white/40 dark:bg-white/[0.03] py-10 px-6 gap-3">
      <Text class="text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
        {props.title}
      </Text>
      <Text class="text-xs text-center text-neutral-500 dark:text-neutral-400 max-w-sm">
        {props.description}
      </Text>
      <If when={props.actionLabel && props.onAction}>
        <ActionButton
          label={props.actionLabel!}
          variant="primary"
          size="sm"
          onPress={props.onAction}
        />
      </If>
    </View>
  );
}

export function ToastBanner() {
  return (
    <If when={toastNotice()}>
      {(notice) => {
        const dotColor = () => {
          switch (notice().tone) {
            case "success":
              return "bg-emerald-500";
            case "error":
              return "bg-rose-500";
            default:
              return "bg-stash-500";
          }
        };
        const tint = () =>
          colorScheme() === "dark"
            ? "rgba(28, 28, 30, 0.72)"
            : "rgba(255, 255, 255, 0.78)";
        return (
          <View
            style={{ pointerEvents: "none" }}
            class="absolute bottom-6 left-4 right-4 items-center justify-center"
          >
            <View
              style={{
                glassEffect: "regular",
                glassTintColor: tint(),
                backdropFilter: "blur(24px)",
              }}
              class="flex-row items-center gap-2 rounded-full border border-white/50 dark:border-white/15 bg-white/80 dark:bg-neutral-900/80 px-4 py-2.5"
            >
              <View class={`size-2 rounded-full ${dotColor()}`} />
              <Text class="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {notice().message}
              </Text>
            </View>
          </View>
        );
      }}
    </If>
  );
}