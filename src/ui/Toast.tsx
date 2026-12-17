import { platform, safeAreaInsets, Text, View } from "nsh";
import { toastNotice } from "../store/appStore";
import { GLASS_REGULAR } from "./Button";
import { mobileToastBottomOffset } from "./layout";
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
      testID="toast-pill"
      style={{ ...GLASS_REGULAR, ...reveal.style }}
      class={`${
        platform.desktop ? "max-w-[520px]" : "max-w-full"
      } flex-row items-start gap-2 rounded-(--radius-card) px-4 py-2.5`}
    >
      <View class={`mt-[5px] size-2 shrink-0 rounded-full ${dotClass()}`} />
      <Text
        testID="toast-text"
        class="shrink min-w-0 text-xs leading-[18px] font-semibold text-foreground"
      >
        {props.message}
      </Text>
    </View>
  );
}

export function ToastBanner() {
  const insets = safeAreaInsets();
  return (
    <If when={toastNotice()}>
      {(notice) => (
        <View
          style={
            platform.desktop
              ? { pointerEvents: "none" }
              : { pointerEvents: "none", bottom: mobileToastBottomOffset(insets().bottom) }
          }
          class={`absolute ${
            platform.desktop ? "bottom-6 " : ""
          }left-4 right-4 items-center justify-center`}
        >
          <ToastPill message={notice().message} tone={notice().tone} />
        </View>
      )}
    </If>
  );
}