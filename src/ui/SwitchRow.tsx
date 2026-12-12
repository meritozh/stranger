import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Switch as BaseSwitch } from "nsh/base";

export function ToggleSwitch(props: {
  checked: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <BaseSwitch
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      onChange={({ checked }) => props.onChange(checked)}
      class="flex-row items-center"
      trackClass="w-11 h-6 rounded-full bg-muted-foreground/30 checked:bg-success p-0.5 justify-center transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring"
      thumbClass="size-5 rounded-full bg-primary-foreground shadow-sm origin-left active:scale-x-120 checked:origin-right checked:translate-x-5 transition-transform duration-150"
    />
  );
}

export function ToggleRow(props: {
  title: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  extra?: JSX.Element;
}) {
  return (
    <View class="flex-row items-center justify-between gap-4 py-2.5">
      <View class="flex-1 gap-0.5">
        <View class="flex-row items-center gap-2">
          <Text class="text-[13px] font-medium text-foreground">{props.title}</Text>
          <If when={props.extra}>{props.extra}</If>
        </View>
        <If when={props.description}>
          <Text class="text-xs text-muted-foreground">{props.description}</Text>
        </If>
      </View>
      <ToggleSwitch
        checked={props.checked}
        disabled={props.disabled}
        accessibilityLabel={props.title}
        onChange={props.onChange}
      />
    </View>
  );
}
