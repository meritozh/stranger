import { platform, Text } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { isAvailable as mobileAvailable } from "nsh/mobile";
import { SegmentedControl as SystemSegmentedControl } from "nsh-system-controls";
import { GLASS_INTERACTIVE, GLASS_REGULAR } from "./Button";
import { triggerSelectionHaptic } from "./layout";

const useSystemSegmentedControl = mobileAvailable && platform.os === "ios";

/**
 * Native macOS 27 / iOS 27 Liquid Glass Segmented Control:
 * - On iOS (when native mobile controls are available), renders UIKit's native
 *   `UISegmentedControl` from `nsh-system-controls` (Liquid Glass on iOS 26+).
 * - On macOS / desktop / headless tests / other platforms, renders `nsh/base`
 *   `Tabs` with a native UI-thread spring-sliding Liquid Glass pill indicator.
 */
export function SegmentedControl<T extends string>(props: {
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  value: () => T;
  onChange: (value: T) => void;
  variant?: "glass" | "surface";
  compact?: boolean;
  fullWidth?: boolean;
  disabled?: boolean;
  class?: string;
}) {
  if (useSystemSegmentedControl) {
    const selectedIndex = () => {
      const current = props.value();
      const idx = props.options.findIndex((o) => o.value === current);
      return idx >= 0 ? idx : props.options.length;
    };

    return (
      <SystemSegmentedControl
        items={props.options.map((o) => ({
          title: o.label,
          disabled: o.disabled,
        }))}
        selectedIndex={selectedIndex()}
        disabled={props.disabled}
        onChange={({ index }) => {
          const opt = props.options[index];
          if (opt && !opt.disabled) {
            props.onChange(opt.value);
          }
        }}
        class={`${props.fullWidth ? "w-full" : ""} ${props.class ?? ""}`.trim()}
      />
    );
  }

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
          const isDisabled = () => Boolean(props.disabled || opt().disabled);
          return (
            <Tab
              selected={active()}
              disabled={isDisabled()}
              onPress={() => {
                if (isDisabled()) return;
                triggerSelectionHaptic();
                props.onChange(opt().value);
              }}
              class={`${props.fullWidth ? "flex-1" : ""} h-full items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45 ${props.compact ? (props.fullWidth ? "px-1.5" : "px-3") : "px-3.5"}`}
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