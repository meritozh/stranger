import { platform, safeAreaInsets, Text, View } from "nsh";
import { Select } from "nsh/base";
import { GLASS_INTERACTIVE } from "./Button";
import { Icon } from "./Icon";
import { triggerSelectionHaptic } from "./layout";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

/**
 * Native Apple macOS 27 / iOS 27 Select Control:
 * - Built on nsh/base `Select` (item-aligned Liquid Glass pop-up menu on macOS, crisp bottom sheet on iOS).
 * - Trigger uses `GLASS_INTERACTIVE` (`glassEffect: "regular interactive"`) concentric capsule.
 * - Mobile bottom sheet includes bottom safe-area inset and 48pt+ comfortable touch rows.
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
  const insets = safeAreaInsets();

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
          if (value != null) {
            triggerSelectionHaptic();
            props.onChange(value as T);
          }
        }}
        accessibilityLabel={props.accessibilityLabel ?? props.label ?? currentLabel()}
        offset={platform.desktop ? 4 : undefined}
        popupStyle={
          platform.desktop
            ? { glassEffect: "regular interactive", backdropFilter: "blur(24px)" }
            : { paddingBottom: Math.max(20, insets().bottom + 12) }
        }
        popupClass={
          platform.desktop
            ? "rounded-[14px] p-[5px] shadow-xl transition-all duration-150"
            : "rounded-t-(--radius-sheet) rounded-b-none border-t border-border bg-popover px-3 pt-3 shadow-xl"
        }
        popupStartingClass={platform.desktop ? "opacity-0 scale-95" : undefined}
        popupEndingClass={platform.desktop ? "opacity-0 scale-95" : undefined}
        backdropClass="bg-scrim"
        itemClass={
          platform.desktop
            ? "rounded-[9px] px-2.5 py-1.5 text-[13px] text-foreground focus:bg-primary focus:text-primary-foreground selected:font-semibold disabled:opacity-45"
            : "min-h-[48px] justify-center rounded-(--radius) px-4 py-3 text-[15px] text-foreground selected:bg-primary/14 selected:text-primary selected:font-semibold active:bg-accent disabled:opacity-45"
        }
        trigger={
          <View
            style={GLASS_INTERACTIVE}
            class={`flex-row items-center justify-between gap-2 rounded-full px-3.5 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring transition-transform duration-100 ${
              props.compact
                ? platform.desktop
                  ? "h-8"
                  : "h-10"
                : platform.desktop
                  ? "h-9"
                  : "h-11"
            } ${props.widthClass ?? "w-full"}`}
          >
            <Text
              class={`flex-1 line-clamp-1 ${
                platform.desktop ? "text-[13px]" : "text-[14px]"
              } font-medium text-foreground`}
            >
              {currentLabel()}
            </Text>
            <Icon name="chevronDown" size={platform.desktop ? 13 : 14} tone="muted" />
          </View>
        }
      />
    </View>
  );
}

/**
 * Native Apple System Settings row with label + description and Liquid Glass Pop-up Select.
 * Stacks vertically on iOS when `stackOnMobile` is set so long option labels never truncate.
 */
export function SelectRow<T extends string>(props: {
  title: string;
  description?: string;
  options: Array<SelectOption<T>>;
  value: () => T;
  onChange: (value: T) => void;
  widthClass?: string;
  stackOnMobile?: boolean;
}) {
  return (
    <If
      when={!platform.desktop && props.stackOnMobile}
      else={
        <View
          class={`flex-row items-center justify-between gap-4 ${
            platform.desktop ? "py-2.5" : "py-3"
          }`}
        >
          <View class="flex-1 gap-0.5">
            <Text
              class={`${
                platform.desktop ? "text-[13px]" : "text-[15px]"
              } font-medium text-foreground`}
            >
              {props.title}
            </Text>
            <If when={props.description}>
              <Text
                class={`${
                  platform.desktop ? "text-xs" : "text-[13px]"
                } text-muted-foreground`}
              >
                {props.description}
              </Text>
            </If>
          </View>
          <SelectField<T>
            compact
            options={props.options}
            value={props.value}
            onChange={props.onChange}
            accessibilityLabel={props.title}
            widthClass={props.widthClass ?? (platform.desktop ? "w-44" : "min-w-[136px] max-w-[56%]")}
          />
        </View>
      }
    >
      <View class="gap-2 py-3">
        <View class="gap-0.5">
          <Text class="text-[15px] font-medium text-foreground">{props.title}</Text>
          <If when={props.description}>
            <Text class="text-[13px] text-muted-foreground">{props.description}</Text>
          </If>
        </View>
        <SelectField<T>
          compact
          options={props.options}
          value={props.value}
          onChange={props.onChange}
          accessibilityLabel={props.title}
          widthClass="w-full"
        />
      </View>
    </If>
  );
}