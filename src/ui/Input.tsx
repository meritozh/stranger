import { platform, Text, View } from "nsh";
import type { KeyboardType, ReturnKeyType } from "nsh";
import { Button as BaseButton, Input as BaseInput } from "nsh/base";
import { Icon } from "./Icon";

export function TextField(props: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  masked?: boolean;
  search?: boolean;
  clearable?: boolean;
  keyboardType?: KeyboardType;
  returnKeyType?: ReturnKeyType;
  onSubmit?: () => void;
  class?: string;
}) {
  const showClear = () => (props.clearable ?? Boolean(props.search)) && props.value.length > 0;
  return (
    <View class={`gap-1 ${props.class ?? ""}`}>
      <If when={props.label}>
        <Text class="text-xs font-medium text-muted-foreground">{props.label}</Text>
      </If>
      <View
        class={`flex-row items-center gap-2 border border-border bg-input px-3 ${
          props.search
            ? platform.desktop
              ? "h-8 rounded-full"
              : "h-10 rounded-full"
            : platform.desktop
              ? "h-9 rounded-(--radius)"
              : "h-11 rounded-(--radius)"
        }`}
      >
        <If when={props.search}>
          <Icon name="search" size={platform.desktop ? 13 : 15} tone="muted" />
        </If>
        <BaseInput
          value={props.value}
          masked={props.masked}
          placeholder={props.placeholder}
          keyboardType={props.keyboardType}
          returnKeyType={props.returnKeyType}
          autoCapitalize="none"
          autoCorrect={false}
          onChange={({ value }) => props.onChange(value)}
          onSubmit={props.onSubmit ? () => props.onSubmit?.() : undefined}
          class={`flex-1 ${
            platform.desktop ? "text-[13px]" : "text-[15px]"
          } text-foreground placeholder:text-muted-foreground`}
        />
        <If when={showClear()}>
          <BaseButton
            accessibilityLabel="Clear"
            onPress={() => props.onChange("")}
            class="p-1.5 -mr-1 rounded-full active:opacity-60"
          >
            <Icon name="x" size={platform.desktop ? 12 : 14} tone="muted" />
          </BaseButton>
        </If>
      </View>
    </View>
  );
}

export function CodeArea(props: {
  value: string;
  onChange: (value: string) => void;
  readonly?: boolean;
  heightClass?: string;
}) {
  return (
    <BaseInput
      multiline
      readonly={props.readonly}
      value={props.value}
      onChange={({ value }) => props.onChange(value)}
      autoCapitalize="none"
      autoCorrect={false}
      class={`${props.heightClass ?? "h-72"} rounded-(--radius) border border-border bg-code-bg p-3 text-xs text-code-foreground`}
      style={{ fontFamily: "Menlo" }}
    />
  );
}