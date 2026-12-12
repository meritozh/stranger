import { Text } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { GLASS_REGULAR } from "./Button";

/**
 * Native macOS 27 / iOS 27 Segmented Control.
 * - `glass` (default): Pure unobstructed NSGlassEffectView capsule with sliding native selection lens.
 * - `surface`: Quiet content-layer segmented track for inside opaque cards.
 */
export function SegmentedControl<T extends string>(props: {
  options: Array<{ value: T; label: string }>;
  value: () => T;
  onChange: (value: T) => void;
  variant?: "glass" | "surface";
  compact?: boolean;
}) {
  const isGlass = () => (props.variant ?? "surface") === "glass";
  return (
    <Tabs
      orientation="horizontal"
      style={isGlass() ? GLASS_REGULAR : undefined}
      indicatorClass={
        isGlass()
          ? "inset-y-[3px] mx-[3px] rounded-full bg-foreground/10"
          : "inset-y-[3px] mx-[3px] rounded-full bg-surface-elevated border border-border"
      }
      class={`flex-row items-center rounded-full p-[3px] ${
        props.compact ? "h-8" : "h-9"
      } ${isGlass() ? "" : "bg-muted border border-border"}`}
    >
      <Each of={props.options} key={(o) => o.value}>
        {(opt) => {
          const active = () => props.value() === opt().value;
          return (
            <Tab
              selected={active()}
              onPress={() => props.onChange(opt().value)}
              class="flex-1 h-full items-center justify-center rounded-full px-3 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Text
                class={`text-xs transition-colors duration-150 ${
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