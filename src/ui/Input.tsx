import { Text, View } from "nsh";
import { Input as BaseInput } from "nsh/base";
import { Icon } from "./Icon";

export function TextField(props: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  masked?: boolean;
  search?: boolean;
  class?: string;
}) {
  return (
    <View class={`gap-1 ${props.class ?? ""}`}>
      <If when={props.label}>
        <Text class="text-xs font-medium text-muted-foreground">{props.label}</Text>
      </If>
      <View
        class={`flex-row items-center gap-2 border border-border bg-input px-3 ${
          props.search ? "h-8 rounded-full" : "h-9 rounded-(--radius)"
        }`}
      >
        <If when={props.search}>
          <Icon name="search" size={13} tone="muted" />
        </If>
        <BaseInput
          value={props.value}
          masked={props.masked}
          placeholder={props.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          onChange={({ value }) => props.onChange(value)}
          class="flex-1 text-[13px] text-foreground placeholder:text-muted-foreground"
        />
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