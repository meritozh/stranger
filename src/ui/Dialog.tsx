import { View } from "nsh";
import type { JSX } from "nsh";
import { Dialog as BaseDialog } from "nsh/base";
import { GLASS_REGULAR } from "./Button";

export function ModalDialog(props: {
  open: boolean;
  onClose: () => void;
  maxWidthClass?: string;
  accessibilityLabel?: string;
  children?: JSX.Element;
}) {
  return (
    <BaseDialog
      open={props.open}
      animation="fade"
      accessibilityLabel={props.accessibilityLabel}
      onOpenChange={({ open }) => {
        if (!open) props.onClose();
      }}
      backdropClass="bg-scrim items-center justify-center p-5"
      style={GLASS_REGULAR}
      class={`w-full ${props.maxWidthClass ?? "max-w-md"} rounded-(--radius-sheet) p-5 gap-4`}
    >
      <View class="gap-4">{props.children}</View>
    </BaseDialog>
  );
}