import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Button, Switch } from "nsh/base";
import { toastNotice } from "../store/appStore";

export function Card(props: { class?: string; children?: JSX.Element }) {
  return (
    <View
      class={`rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 ${props.class ?? ""}`}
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
        <Text class="text-base font-bold text-slate-900 dark:text-slate-50">
          {props.title}
        </Text>
        <If when={props.subtitle}>
          <Text class="text-xs text-slate-500 dark:text-slate-400">{props.subtitle}</Text>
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
          wrap: "bg-emerald-500/12 border-emerald-500/25",
          dot: "bg-emerald-500",
          text: "text-emerald-700 dark:text-emerald-300",
        };
      case "blue":
        return {
          wrap: "bg-stash-500/12 border-stash-500/25",
          dot: "bg-stash-500",
          text: "text-stash-600 dark:text-stash-400",
        };
      case "amber":
        return {
          wrap: "bg-amber-500/12 border-amber-500/25",
          dot: "bg-amber-500",
          text: "text-amber-700 dark:text-amber-300",
        };
      case "rose":
        return {
          wrap: "bg-rose-500/12 border-rose-500/25",
          dot: "bg-rose-500",
          text: "text-rose-700 dark:text-rose-300",
        };
      default:
        return {
          wrap: "bg-slate-500/10 border-slate-500/20",
          dot: "bg-slate-400",
          text: "text-slate-600 dark:text-slate-300",
        };
    }
  };

  return (
    <View class={`flex-row items-center gap-1.5 rounded-full border px-2.5 py-1 ${palette().wrap}`}>
      <View class={`size-1.5 rounded-full ${palette().dot}`} />
      <Text class={`text-xs font-semibold ${palette().text}`}>{props.label}</Text>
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
  const cls = () => {
    const pad = props.size === "sm" ? "px-3 py-1.5 rounded-lg" : "px-4 py-2.5 rounded-xl";
    switch (props.variant ?? "secondary") {
      case "primary":
        return `${pad} bg-stash-500 active:opacity-80 disabled:opacity-50`;
      case "danger":
        return `${pad} bg-rose-500/12 border border-rose-500/25 active:opacity-75 disabled:opacity-50`;
      case "ghost":
        return `${pad} bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 active:opacity-70 disabled:opacity-50`;
      default:
        return `${pad} bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 active:opacity-75 disabled:opacity-50`;
    }
  };

  const txtCls = () => {
    const sz = props.size === "sm" ? "text-xs" : "text-sm";
    switch (props.variant ?? "secondary") {
      case "primary":
        return `${sz} font-semibold text-white`;
      case "danger":
        return `${sz} font-semibold text-rose-600 dark:text-rose-400`;
      default:
        return `${sz} font-semibold text-slate-800 dark:text-slate-100`;
    }
  };

  return (
    <Button
      disabled={props.disabled || props.busy}
      busy={props.busy}
      onPress={props.onPress}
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
    <View class="flex-row rounded-xl bg-slate-100 dark:bg-slate-800/90 p-1 gap-1">
      <Each of={props.options} key={(o) => o.value}>
        {(opt) => {
          const active = () => props.value() === opt().value;
          return (
            <Button
              selected={active()}
              onPress={() => props.onChange(opt().value)}
              class={`flex-1 items-center justify-center rounded-lg py-1.5 px-2.5 ${
                active()
                  ? "bg-white dark:bg-slate-700 border border-slate-200/70 dark:border-slate-600"
                  : "bg-transparent"
              }`}
            >
              <Text
                class={`text-xs font-semibold ${
                  active()
                    ? "text-stash-600 dark:text-white"
                    : "text-slate-600 dark:text-slate-400"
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
          <Text class="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {props.title}
          </Text>
          <If when={props.extra}>{props.extra}</If>
        </View>
        <If when={props.description}>
          <Text class="text-xs text-slate-500 dark:text-slate-400">{props.description}</Text>
        </If>
      </View>
      <Switch
        checked={props.checked}
        disabled={props.disabled}
        onChange={({ checked }) => props.onChange(checked)}
        trackClass="w-11 h-6 rounded-full bg-slate-300 dark:bg-slate-700 checked:bg-stash-500 p-0.5 justify-center"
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
    <View class="flex-1 min-w-[135px] rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 gap-1">
      <View class="flex-row items-center gap-1.5">
        <View class={`size-2 rounded-full ${props.accent ?? "bg-stash-500"}`} />
        <Text class="text-xs font-medium text-slate-500 dark:text-slate-400">
          {props.label}
        </Text>
      </View>
      <Text class="text-xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
        {props.value}
      </Text>
      <If when={props.sub}>
        <Text class="text-xs text-slate-400 dark:text-slate-500 tabular-nums">{props.sub}</Text>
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
    <View class="items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 py-10 px-6 gap-3">
      <Text class="text-base font-bold text-slate-800 dark:text-slate-100">{props.title}</Text>
      <Text class="text-xs text-center text-slate-500 dark:text-slate-400 max-w-sm">
        {props.description}
      </Text>
      <If when={props.actionLabel && props.onAction}>
        <ActionButton label={props.actionLabel!} variant="primary" size="sm" onPress={props.onAction} />
      </If>
    </View>
  );
}

export function ToastBanner() {
  return (
    <If when={toastNotice()}>
      {(notice) => {
        const bg = () => {
          switch (notice().tone) {
            case "success":
              return "bg-emerald-600";
            case "error":
              return "bg-rose-600";
            default:
              return "bg-slate-900 dark:bg-slate-700";
          }
        };
        return (
          <View
            style={{ pointerEvents: "none" }}
            class="absolute bottom-5 left-4 right-4 items-center justify-center"
          >
            <View class={`rounded-full px-4 py-2.5 ${bg()}`}>
              <Text class="text-xs font-semibold text-white">{notice().message}</Text>
            </View>
          </View>
        );
      }}
    </If>
  );
}