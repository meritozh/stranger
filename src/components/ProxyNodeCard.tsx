import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { delayBadgeColorClass } from "../features/proxies";
import {
  proxiesMap,
  proxiesSource,
  selectProxyNode,
  testSingleNodeDelay,
} from "../store/appStore";
import { triggerSelectionHaptic } from "../ui";

export function ProxyNodeCard(props: {
  groupName: string;
  nodeName: () => string;
  currentNow: () => string;
  selectable: boolean;
  getDelay: (name: string) => number | null;
  gridRow: boolean;
  layout: "desktop" | "mobile";
}) {
  const selected = () => props.currentNow() === props.nodeName();
  const raw = () => proxiesMap()[props.nodeName()];
  const delay = () => props.getDelay(props.nodeName());
  const isDesktop = () => props.layout === "desktop";

  const sizeClass = () => {
    if (props.gridRow) {
      return isDesktop()
        ? "min-w-0 w-full h-full min-h-[58px]"
        : "min-w-0 w-full h-full min-h-[62px]";
    }
    return isDesktop() ? "w-full" : "w-full min-h-[54px]";
  };

  const containerClass = () => {
    if (props.gridRow) {
      return `${sizeClass()} justify-between rounded-(--radius) border p-3 gap-1.5 transition-colors duration-150 active:scale-(--press-scale) focus-visible:ring-2 focus-visible:ring-ring ${
        selected()
          ? "border-primary bg-primary/10"
          : "border-border bg-surface-elevated hover:bg-accent"
      }`;
    }
    return `${sizeClass()} py-2.5 px-1 gap-1 border-b border-border transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring ${
      selected() ? "bg-primary/8" : "bg-transparent hover:bg-accent/60 active:bg-accent"
    }`;
  };

  return (
    <Button
      testID={`proxy-node-${props.groupName}-${props.nodeName()}`}
      selected={selected()}
      onPress={() => {
        triggerSelectionHaptic();
        if (props.selectable) {
          void selectProxyNode(props.groupName, props.nodeName());
        } else {
          void testSingleNodeDelay(props.nodeName());
        }
      }}
      class={containerClass()}
    >
      <View class="flex-row items-center justify-between gap-2">
        <Text
          class={`flex-1 min-w-0 line-clamp-1 text-xs font-semibold ${
            selected() ? "text-primary" : "text-foreground"
          }`}
        >
          {props.nodeName()}
        </Text>
        <If when={selected()}>
          <View class="size-2 rounded-full bg-primary" />
        </If>
      </View>
      <View class="flex-row items-center justify-between gap-2">
        <View class="flex-1 min-w-0">
          <Text class="line-clamp-1 text-[11px] text-muted-foreground">
            {raw()?.type ?? "Proxy"}
            {!isDesktop() && raw()?.server ? ` · ${raw()?.server}` : ""}
          </Text>
          <If when={!isDesktop() ? raw()?.dialerProxy : undefined}>
            {(dp) => (
              <Text class="line-clamp-1 text-[10px] text-primary">
                {t("proxies.viaRelay", { proxy: dp() })}
              </Text>
            )}
          </If>
        </View>
        <If when={proxiesSource() === "live"}>
          <Button
            onPress={() => void testSingleNodeDelay(props.nodeName())}
            class="px-1.5 py-0.5 rounded bg-muted hover:bg-accent"
          >
            <Text
              class={`text-[11px] font-semibold tabular-nums ${delayBadgeColorClass(delay())}`}
            >
              {delay() == null
                ? t("proxies.testSpeed")
                : delay()! <= 0
                  ? t("status.timeout")
                  : `${delay()} ms`}
            </Text>
          </Button>
        </If>
      </View>
    </Button>
  );
}