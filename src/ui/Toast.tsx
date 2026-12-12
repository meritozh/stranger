import { Text, View } from "nsh";
import { toastNotice } from "../store/appStore";
import { GLASS_REGULAR } from "./Button";
import { createRevealMotion } from "./motion";

function ToastPill(props: { message: string; tone: "info" | "success" | "error" }) {
  const reveal = createRevealMotion(200);
  const dotClass = () => {
    switch (props.tone) {
      case "success":
        return "bg-success";
      case "error":
        return "bg-destructive";
      default:
        return "bg-primary";
    }
  };
  return (
    <View
      style={{ ...GLASS_REGULAR, ...reveal.style }}
      class="flex-row items-center gap-2 rounded-full px-4 py-2"
    >
      <View class={`size-2 rounded-full ${dotClass()}`} />
      <Text class="text-xs font-semibold text-foreground">{props.message}</Text>
    </View>
  );
}

export function ToastBanner() {
  return (
    <If when={toastNotice()}>
      {(notice) => (
        <View
          style={{ pointerEvents: "none" }}
          class="absolute bottom-6 left-4 right-4 items-center justify-center"
        >
          <ToastPill message={notice().message} tone={notice().tone} />
        </View>
      )}
    </If>
  );
}