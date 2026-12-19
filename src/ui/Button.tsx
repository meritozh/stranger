import { platform, Text, View } from "nsh";
import { t } from "nsh/i18n";
import type { ViewStyle } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Icon } from "./Icon";
import type { IconName, IconTone } from "./Icon";

export const GLASS_REGULAR: ViewStyle = {
  glassEffect: "regular",
  backdropFilter: "blur(20px)",
};

export const GLASS_INTERACTIVE: ViewStyle = {
  glassEffect: "regular interactive",
  backdropFilter: "blur(20px)",
};

export type ButtonVariant = "primary" | "glass" | "secondary" | "ghost" | "danger" | "success";
export type ButtonSize = "sm" | "md";

/**
 * Stranger unified button following Apple macOS 27 & iOS 27 HIG:
 * - `glass`: Pure unobstructed NSGlassEffectView / UIGlassEffect (for toolbars & floating controls).
 * - `primary` / `success` / `danger`: High-contrast solid semantic capsule (stays crisp even in inactive windows).
 * - `secondary` / `ghost`: Quiet content-layer buttons with hover wash and native press scale.
 */
export function ActionButton(props: {
  label: string;
  icon?: IconName;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
  onPress?: () => void;
}) {
  const variant = () => props.variant ?? "secondary";
  const size = () => props.size ?? "md";

  const style = (): ViewStyle | undefined =>
    variant() === "glass" ? GLASS_INTERACTIVE : undefined;

  const containerClass = () => {
    const dim =
      size() === "sm"
        ? platform.desktop
          ? "h-7 px-3 rounded-full gap-1.5"
          : "min-h-[36px] px-3.5 rounded-full gap-1.5"
        : platform.desktop
          ? "h-8 px-4 rounded-full gap-1.5"
          : "min-h-[44px] px-4 rounded-full gap-2";
    const width = props.fullWidth ? "w-full" : "";
    const base = `${dim} ${width} flex-row items-center justify-center transition-transform duration-150 active:scale-(--press-scale) focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45`;
    switch (variant()) {
      case "glass":
        return base;
      case "primary":
        return `${base} bg-primary hover:bg-primary/90`;
      case "success":
        return `${base} bg-success hover:bg-success/90`;
      case "danger":
        return `${base} bg-destructive/12 hover:bg-destructive/18`;
      case "ghost":
        return `${base} bg-transparent hover:bg-accent`;
      default:
        return `${base} bg-secondary hover:bg-accent border border-border`;
    }
  };

  const textClass = () => {
    const sz =
      size() === "sm"
        ? platform.desktop
          ? "text-xs"
          : "text-[13px]"
        : platform.desktop
          ? "text-[13px]"
          : "text-[14px]";
    switch (variant()) {
      case "primary":
        return `${sz} font-semibold text-primary-foreground`;
      case "success":
        return `${sz} font-semibold text-success-foreground`;
      case "danger":
        return `${sz} font-semibold text-destructive`;
      default:
        return `${sz} font-medium text-foreground`;
    }
  };

  const iconTone = (): IconTone => {
    switch (variant()) {
      case "primary":
      case "success":
        return "primaryForeground";
      case "danger":
        return "destructive";
      default:
        return "foreground";
    }
  };

  const displayLabel = () => {
    if (!props.busy) return props.label;
    return props.label.endsWith("…") || props.label.endsWith("...")
      ? props.label
      : `${props.label}…`;
  };

  return (
    <BaseButton
      testID={props.testID}
      disabled={props.disabled || props.busy}
      busy={props.busy}
      onPress={props.onPress}
      style={style()}
      class={containerClass()}
    >
      <If when={props.icon}>
        <Icon
          name={props.icon!}
          size={size() === "sm" ? (platform.desktop ? 13 : 14) : platform.desktop ? 14 : 15}
          tone={iconTone()}
        />
      </If>
      <Text class={textClass()}>{displayLabel()}</Text>
    </BaseButton>
  );
}

/** Circular Liquid Glass icon button (Apple macOS 27 toolbar style, e.g. Shortcuts `+` / sidebar toggle). */
export function IconButton(props: {
  icon: IconName;
  accessibilityLabel: string;
  tone?: IconTone;
  glass?: boolean;
  disabled?: boolean;
  testID?: string;
  onPress?: () => void;
}) {
  const useGlass = () => props.glass !== false;
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      disabled={props.disabled}
      onPress={props.onPress}
      style={useGlass() ? GLASS_INTERACTIVE : undefined}
      class={`${
        platform.desktop ? "size-8" : "size-10"
      } rounded-full items-center justify-center transition-transform duration-150 active:scale-(--press-scale) focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45 ${
        useGlass() ? "" : "hover:bg-accent"
      }`}
    >
      <Icon name={props.icon} size={platform.desktop ? 15 : 17} tone={props.tone ?? "foreground"} />
    </BaseButton>
  );
}

/** Toolbar Liquid Glass status capsule (dot + label, untinted glass so it stays crisp active or inactive). */
export function ToolbarStatusButton(props: {
  running: boolean;
  busy?: boolean;
  transition?: "starting" | "stopping" | null;
  testID?: string;
  onPress: () => void;
}) {
  const isBusy = () => Boolean(props.busy || props.transition);
  const statusLabel = () => {
    if (props.transition === "starting") return t("status.starting");
    if (props.transition === "stopping") return t("status.stopping");
    if (props.busy) return t("status.processing");
    return props.running ? t("status.running") : t("status.stopped");
  };
  const a11yLabel = () => {
    if (props.transition === "starting") return t("status.starting");
    if (props.transition === "stopping") return t("status.stopping");
    return props.running ? t("dashboard.stopProxy") : t("dashboard.startProxy");
  };
  const dotClass = () => {
    if (isBusy()) return "bg-warning";
    return props.running ? "bg-success" : "bg-muted-foreground/50";
  };

  return (
    <BaseButton
      testID={props.testID}
      disabled={isBusy()}
      busy={isBusy()}
      accessibilityLabel={a11yLabel()}
      onPress={props.onPress}
      style={GLASS_INTERACTIVE}
      class={`${
        platform.desktop ? "h-8 text-xs" : "h-10"
      } px-3.5 rounded-full flex-row items-center justify-center gap-2 transition-transform duration-150 active:scale-(--press-scale) focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45`}
    >
      <View class={`size-2 rounded-full ${dotClass()}`} />
      <Text class={`${platform.desktop ? "text-xs" : "text-[13px]"} font-semibold text-foreground`}>
        {statusLabel()}
      </Text>
    </BaseButton>
  );
}