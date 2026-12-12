import { Text, View } from "nsh";
import { Select } from "nsh/base";
import { GLASS_REGULAR } from "./Button";
import { Icon } from "./Icon";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

/**
 * Compact Apple macOS 27 / iOS 27 Pop-up Select Control:
 * - Built on nsh/base `Select` (native item-aligned pop-up button on macOS, bottom sheet on iOS).
 * - Liquid Glass popup surface (`GLASS_REGULAR`) with crisp entrance/exit transitions.
 * - Replaces wide SegmentedControls for 1-of-N form/filter selections.
 */
export function SelectField<T extends string>(props: {
  label?: string;
  options: Array<SelectOption<T>>;
  value: () => T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
  placeholder?: string;
  widthClass?: string;
  compact?: boolean;
  class?: string;
}) {
  const items = () =>
    props.options.map((o) => ({
      value: o.value,
      title: o.label,
      disabled: o.disabled,
    }));

  const currentLabel = () =>
    props.options.find((o) => o.value === props.value())?.label ??
    props.placeholder ??
    props.value();

  return (
    <View class={`gap-1 ${props.class ?? ""}`}>
      <If when={props.label}>
        <Text class="text-xs font-medium text-muted-foreground">{props.label}</Text>
      </If>
      <Select
        items={items()}
        value={props.value()}
        onChange={({ value }) => {
          if (value != null) props.onChange(value as T);
        }}
        accessibilityLabel={props.accessibilityLabel ?? props.label ?? currentLabel()}
        offset={4}
        popupStyle={GLASS_REGULAR}
        popupClass="rounded-(--radius-card) p-1.5 shadow-lg transition-all duration-150"
        popupStartingClass="opacity-0 scale-95"
        popupEndingClass="opacity-0 scale-95"
        backdropClass="bg-scrim"
        itemClass="rounded-lg px-2.5 py-1.5 text-[13px] text-foreground focus:bg-primary focus:text-primary-foreground selected:font-semibold disabled:opacity-45"
        trigger={
          <View
            class={`flex-row items-center justify-between gap-2 rounded-(--radius) border border-border bg-surface-elevated px-3 hover:bg-accent active:opacity-85 focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-150 ${
              props.compact ? "h-8" : "h-9"
            } ${props.widthClass ?? "w-full"}`}
          >
            <Text class="flex-1 line-clamp-1 text-[13px] font-medium text-foreground">
              {currentLabel()}
            </Text>
            <Icon name="chevronDown" size={13} tone="muted" />
          </View>
        }
      />
    </View>
  );
}

/**
 * Native Apple System Settings horizontal row with label + description on left
 * and a compact trailing Pop-up Select on the right.
 */
export function SelectRow<T extends string>(props: {
  title: string;
  description?: string;
  options: Array<SelectOption<T>>;
  value: () => T;
  onChange: (value: T) => void;
  widthClass?: string;
}) {
  return (
    <View class="flex-row items-center justify-between gap-4 py-2.5">
      <View class="flex-1 gap-0.5">
        <Text class="text-[13px] font-medium text-foreground">{props.title}</Text>
        <If when={props.description}>
          <Text class="text-xs text-muted-foreground">{props.description}</Text>
        </If>
      </View>
      <SelectField<T>
        compact
        options={props.options}
        value={props.value}
        onChange={props.onChange}
        accessibilityLabel={props.title}
        widthClass={props.widthClass ?? "w-44"}
      />
    </View>
  );
}