import { Text, View } from "nsh";
import type { JSX, ViewStyle } from "nsh";
import { Button, Switch, Tab, Tabs } from "nsh/base";
import { toastNotice } from "../store/appStore";

/** Pure native Apple Liquid Glass (macOS 26/27 & iOS 26/27). Never paint an opaque bg/border over it. */
export const GLASS_REGULAR_STYLE: ViewStyle = {
  glassEffect: "regular",
  backdropFilter: "blur(20px)",
};

/** Interactive native Apple Liquid Glass (macOS 27+ swells & highlights on hover/press). */
export const GLASS_INTERACTIVE_STYLE: ViewStyle = {
  glassEffect: "regular interactive",
  backdropFilter: "blur(20px)",
};

export const INPUT_WELL_CLASS =
  "rounded-[10px] bg-black/[0.045] dark:bg-white/[0.07] border border-black/[0.07] dark:border-white/[0.09] px-3 py-1.5 text-[13px] text-[#1d1d1f] dark:text-neutral-100";

export const GLASS_DIALOG_CLASS = "w-full rounded-[22px] p-5 gap-4";

/**
 * Content-layer grouped surface (Apple HIG: content stays crisp & opaque;
 * Liquid Glass is reserved for navigation & floating controls).
 */
export function Card(props: { class?: string; children?: JSX.Element }) {
  return (
    <View
      class={`rounded-[14px] border border-black/[0.05] dark:border-white/[0.07] bg-[#f5f5f7] dark:bg-[#2c2c2e] p-4 ${props.class ?? ""}`}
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
        <Text class="text-[14px] font-semibold text-[#1d1d1f] dark:text-neutral-50">
          {props.title}
        </Text>
        <If when={props.subtitle}>
          <Text class="text-xs text-black/50 dark:text-white/50">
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
          wrap: "bg-emerald-500/12",
          dot: "bg-[#34c759]",
          text: "text-emerald-700 dark:text-emerald-300",
        };
      case "blue":
        return {
          wrap: "bg-[#007aff]/12",
          dot: "bg-[#007aff]",
          text: "text-[#007aff] dark:text-[#0a84ff]",
        };
      case "amber":
        return {
          wrap: "bg-amber-500/12",
          dot: "bg-[#ff9500]",
          text: "text-amber-700 dark:text-amber-300",
        };
      case "rose":
        return {
          wrap: "bg-rose-500/12",
          dot: "bg-[#ff3b30]",
          text: "text-rose-600 dark:text-rose-400",
        };
      default:
        return {
          wrap: "bg-black/[0.05] dark:bg-white/[0.08]",
          dot: "bg-black/35 dark:bg-white/40",
          text: "text-black/65 dark:text-white/65",
        };
    }
  };

  return (
    <View class={`flex-row items-center gap-1.5 rounded-full px-2.5 py-1 ${palette().wrap}`}>
      <View class={`size-1.5 rounded-full ${palette().dot}`} />
      <Text class={`text-[11px] font-medium ${palette().text}`}>{props.label}</Text>
    </View>
  );
}

/**
 * Native macOS 27 / iOS 27 Liquid Glass capsule button.
 * Uses pure NSGlassEffectView / UIGlassEffect (no opaque bg/border painting over the glass).
 */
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
        backdropFilter: "blur(20px)",
      };
    }
    if (v === "danger") {
      return {
        glassEffect: "regular interactive",
        glassTintColor: "#ff3b30",
        backdropFilter: "blur(20px)",
      };
    }
    return {
      glassEffect: "regular interactive",
      backdropFilter: "blur(20px)",
    };
  };

  const cls = () => {
    const pad = props.size === "sm" ? "h-7 px-3 rounded-full" : "h-8 px-4 rounded-full";
    if ((props.variant ?? "secondary") === "ghost") {
      return `${pad} hover:bg-black/[0.05] dark:hover:bg-white/[0.08] disabled:opacity-45`;
    }
    return `${pad} disabled:opacity-45`;
  };

  const txtCls = () => {
    const sz = props.size === "sm" ? "text-xs" : "text-[13px]";
    const v = props.variant ?? "secondary";
    if (v === "primary" || v === "danger") {
      return `${sz} font-semibold text-white`;
    }
    return `${sz} font-medium text-[#1d1d1f] dark:text-neutral-100`;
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

/**
 * Native macOS 27 / iOS 27 Liquid Glass Segmented Control:
 * Single shared NSGlassEffectView capsule with a natively animated sliding selection lens (`Tabs`).
 */
export function SegmentedControl<T extends string>(props: {
  options: Array<{ value: T; label: string }>;
  value: () => T;
  onChange: (value: T) => void;
  compact?: boolean;
}) {
  return (
    <Tabs
      orientation="horizontal"
      style={GLASS_REGULAR_STYLE}
      indicatorClass="inset-y-[3px] rounded-full bg-black/[0.08] dark:bg-white/[0.16]"
      class={`flex-row items-center rounded-full p-[3px] ${props.compact ? "h-8" : "h-9"}`}
    >
      <Each of={props.options} key={(o) => o.value}>
        {(opt) => {
          const active = () => props.value() === opt().value;
          return (
            <Tab
              selected={active()}
              onPress={() => props.onChange(opt().value)}
              class="flex-1 h-full items-center justify-center rounded-full px-3"
            >
              <Text
                class={`text-xs ${
                  active()
                    ? "font-semibold text-[#1d1d1f] dark:text-white"
                    : "font-medium text-black/60 dark:text-white/60"
                }`}
              >
                {opt().label}
              </Text>
            </Tab>
          );
        }}
      </Each>
    </Tabs>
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
    <View class="flex-row items-center justify-between gap-3 py-2">
      <View class="flex-1 gap-0.5">
        <View class="flex-row items-center gap-2">
          <Text class="text-[13px] font-medium text-[#1d1d1f] dark:text-neutral-100">
            {props.title}
          </Text>
          <If when={props.extra}>{props.extra}</If>
        </View>
        <If when={props.description}>
          <Text class="text-xs text-black/50 dark:text-white/50">
            {props.description}
          </Text>
        </If>
      </View>
      <Switch
        checked={props.checked}
        disabled={props.disabled}
        onChange={({ checked }) => props.onChange(checked)}
        trackClass="w-10 h-6 rounded-full bg-black/[0.15] dark:bg-white/[0.2] checked:bg-[#34c759] p-0.5 justify-center"
        thumbClass="size-5 rounded-full bg-white checked:translate-x-4"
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
    <View class="flex-1 min-w-[135px] rounded-[14px] border border-black/[0.05] dark:border-white/[0.07] bg-[#f5f5f7] dark:bg-[#2c2c2e] p-3.5 gap-1">
      <View class="flex-row items-center gap-1.5">
        <View class={`size-2 rounded-full ${props.accent ?? "bg-[#007aff]"}`} />
        <Text class="text-xs font-medium text-black/55 dark:text-white/55">
          {props.label}
        </Text>
      </View>
      <Text class="text-xl font-bold text-[#1d1d1f] dark:text-white tabular-nums">
        {props.value}
      </Text>
      <If when={props.sub}>
        <Text class="text-[11px] text-black/45 dark:text-white/45 tabular-nums">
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
    <View class="items-center justify-center rounded-[14px] border border-dashed border-black/[0.1] dark:border-white/[0.12] bg-[#f5f5f7]/60 dark:bg-[#2c2c2e]/50 py-10 px-6 gap-3">
      <Text class="text-[14px] font-semibold text-[#1d1d1f] dark:text-neutral-100">
        {props.title}
      </Text>
      <Text class="text-xs text-center text-black/50 dark:text-white/50 max-w-sm">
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
              return "bg-[#34c759]";
            case "error":
              return "bg-[#ff3b30]";
            default:
              return "bg-[#007aff]";
          }
        };
        return (
          <View
            style={{ pointerEvents: "none" }}
            class="absolute bottom-6 left-4 right-4 items-center justify-center"
          >
            <View
              style={GLASS_REGULAR_STYLE}
              class="flex-row items-center gap-2 rounded-full px-4 py-2"
            >
              <View class={`size-2 rounded-full ${dotColor()}`} />
              <Text class="text-xs font-semibold text-[#1d1d1f] dark:text-neutral-100">
                {notice().message}
              </Text>
            </View>
          </View>
        );
      }}
    </If>
  );
}