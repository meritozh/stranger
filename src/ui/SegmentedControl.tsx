import { nativeComponent, Text } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { StrangerCore } from "stranger-native";
import { GLASS_REGULAR } from "./Button";

const NativeAppleSegmented = nativeComponent<
  { labels: string[]; selectedIndex: number; compact?: boolean },
  { change: { index: number } }
>("stranger.segmented", {
  props: ["labels", "selectedIndex", "compact"],
  events: ["change"],
});

/**
 * Native macOS 27 / iOS 27 Segmented Control.
 * Uses real AppKit NSSegmentedControl (macOS) / UIKit UISegmentedControl (iOS)
 * for genuine system Liquid Glass sliding lens & concentric capsule geometry,
 * falling back to nsh/base Tabs in headless tests.
 */
export function SegmentedControl<T extends string>(props: {
  options: Array<{ value: T; label: string }>;
  value: () => T;
  onChange: (value: T) => void;
  variant?: "glass" | "surface";
  compact?: boolean;
}) {
  if (StrangerCore.hasNativeControls()) {
    const labels = () => props.options.map((o) => o.label);
    const selectedIndex = () => {
      const cur = props.value();
      const idx = props.options.findIndex((o) => o.value === cur);
      return idx >= 0 ? idx : 0;
    };
    return (
      <NativeAppleSegmented
        labels={labels()}
        selectedIndex={selectedIndex()}
        compact={props.compact ?? false}
        onChange={(e) => {
          const opt = props.options[e.index];
          if (opt) props.onChange(opt.value);
        }}
        class={props.compact ? "h-8 w-full" : "h-9 w-full"}
      />
    );
  }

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