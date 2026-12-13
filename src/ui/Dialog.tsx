import { platform, safeAreaInsets, View } from "nsh";
import type { JSX } from "nsh";
import { Dialog as BaseDialog, Sheet as BaseSheet } from "nsh/base";
import { GLASS_REGULAR } from "./Button";

export function ModalDialog(props: {
  open: boolean;
  onClose: () => void;
  maxWidthClass?: string;
  accessibilityLabel?: string;
  children?: JSX.Element;
}) {
  const insets = safeAreaInsets();
  const isIOSHost = platform.os === "ios";

  return (
    <BaseDialog
      open={props.open}
      animation={isIOSHost ? "slide" : "fade"}
      presentation={isIOSHost ? "pageSheet" : undefined}
      grabber={isIOSHost}
      closeOnSwipe={isIOSHost}
      accessibilityLabel={props.accessibilityLabel}
      onOpenChange={({ open }) => {
        if (!open) props.onClose();
      }}
      backdropClass={
        isIOSHost
          ? undefined
          : "bg-scrim pt-[env(safe-area-inset-top)] pb-[env(keyboard-inset-height)] px-3"
      }
      style={
        platform.desktop
          ? { ...GLASS_REGULAR, maxHeight: "88%" }
          : isIOSHost
            ? { paddingBottom: Math.max(20, insets().bottom + 12) }
            : { maxHeight: "86%" }
      }
      class={
        platform.desktop
          ? `m-auto w-[92%] ${props.maxWidthClass ?? "max-w-md"} rounded-(--radius-sheet) p-5 gap-4`
          : isIOSHost
            ? "flex-1 bg-background px-4 pt-6 gap-4"
            : `m-auto w-[92%] ${props.maxWidthClass ?? "max-w-md"} rounded-(--radius-sheet) border border-border bg-popover p-5 gap-4 shadow-xl`
      }
    >
      <View class={isIOSHost ? "flex-1 gap-4 min-h-0" : "gap-4 min-h-0 shrink"}>
        {props.children}
      </View>
    </BaseDialog>
  );
}

/** Mobile bottom sheet for detail inspectors & quick action panels, with native swipe-to-dismiss. */
export function BottomSheet(props: {
  open: boolean;
  onClose: () => void;
  accessibilityLabel?: string;
  children?: JSX.Element;
}) {
  const insets = safeAreaInsets();
  return (
    <BaseSheet
      open={props.open}
      side="bottom"
      closeOnSwipe
      grabber
      grabberClass="py-2.5 items-center justify-center"
      grabberContent={<View class="h-1 w-9 rounded-full bg-muted-foreground/35" />}
      accessibilityLabel={props.accessibilityLabel}
      onOpenChange={({ open }) => {
        if (!open) props.onClose();
      }}
      backdropClass="bg-scrim"
      popupStyle={{
        maxHeight: "84%",
        paddingBottom: Math.max(20, insets().bottom + 12),
      }}
      popupClass="rounded-t-(--radius-sheet) border-t border-border bg-background px-4 pb-2 shadow-xl"
    >
      <View class="gap-3 min-h-0">{props.children}</View>
    </BaseSheet>
  );
}