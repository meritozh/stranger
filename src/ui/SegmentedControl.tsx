import { platform, Text } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { GLASS_INTERACTIVE, GLASS_REGULAR } from "./Button";
import { triggerSelectionHaptic } from "./layout";

/**
 * Native macOS 27 / iOS 27 Liquid Glass Segmented Control:
 * - Built on nsh/base `Tabs` (native UI-thread Spring 280ms / damping 0.85 sliding indicator).
 * - The sliding selection pill itself is a real NSGlassEffectView / UIGlassEffect
 *   ("regular interactive") lens that refracts and blooms interactively.
 * - Outer track uses p-[3px] with rounded-full (r = h/2) and indicator uses
 *   inset-y-[3px] rounded-full (r = (h-6)/2) — mathematically concentric on all 4 edges.
 */
export function SegmentedControl<T extends string>(props: {
  options: Array<{ value: T; label: string }>;
  value: () => T;
  onChange: (value: T) => void;
  variant?: "glass" | "surface";
  compact?: boolean;
  fullWidth?: boolean;
  class?: string;
}) {
  const isGlass = () => (props.variant ?? "surface") === "glass";
  return (
    <Tabs
      orientation="horizontal"
      style={isGlass() ? GLASS_REGULAR : undefined}
      indicatorStyle={GLASS_INTERACTIVE}
      indicatorClass="inset-y-[3px] rounded-full"
      class={`flex-row items-center rounded-full p-[3px] ${
        props.fullWidth ? "w-full" : ""
      } ${
        props.compact
          ? platform.desktop
            ? "h-8"
            : "h-9"
          : platform.desktop
            ? "h-9"
            : "h-10"
      } ${
        isGlass() ? "" : "bg-muted border border-border"
      } ${props.class ?? ""}`}
    >
      <Each of={props.options} key={(o) => o.value}>
        {(opt) => {
          const active = () => props.value() === opt().value;
          return (
            <Tab
              selected={active()}
              onPress={() => {
                triggerSelectionHaptic();
                props.onChange(opt().value);
              }}
              class={`${props.fullWidth ? "flex-1" : ""} h-full items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring ${props.compact ? (props.fullWidth ? "px-1.5" : "px-3") : "px-3.5"}`}
            >
              <Text
                class={`line-clamp-1 ${
                  platform.desktop ? "text-xs" : "text-[13px]"
                } transition-colors duration-150 ${
                  active()
                    ? "font-semibold text-foreground"
                    : "font-medium text-muted-foreground"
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