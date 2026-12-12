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
      trackClass="w-12 h-6 rounded-full bg-muted-foreground/30 checked:bg-success p-[2px] justify-center transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring"
      thumbClass="w-7 h-5 rounded-full bg-primary-foreground active:bg-primary-foreground/25 shadow-sm origin-left active:scale-x-115 active:scale-y-110 checked:origin-right checked:translate-x-4 transition-all duration-200"
      thumbStyle={{
        glassEffect: "clear interactive",
        backdropFilter: "blur(8px)",
      }}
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