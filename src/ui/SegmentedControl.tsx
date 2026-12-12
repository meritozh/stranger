import { Text } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { GLASS_REGULAR } from "./Button";

/**
 * Native macOS 27 / iOS 27 Segmented Control.
 * Outer track uses p-[3px] with rounded-full (r = h/2), and the sliding indicator uses
 * inset-y-[3px] rounded-full (r = (h-6)/2) with no extra horizontal margin — ensuring
 * exact 3px concentric gap on all 4 edges.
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
          ? "inset-y-[3px] rounded-full bg-foreground/10"
          : "inset-y-[3px] rounded-full bg-surface-elevated shadow-xs"
      }
      class={`flex-row items-center rounded-full p-[3px] h-8 ${
        isGlass() ? "" : "bg-muted border border-border"
      }`}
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