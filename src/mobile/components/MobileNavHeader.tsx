import { type JSX, View } from "nsh";
import { type NavPageProps } from "nsh/base";
import { t } from "nsh/i18n";
import {
  busyAction,
  coreStatus,
  handleToolbarRefresh,
  toggleCoreRunning,
} from "../../store/appStore";
import { IconButton, ToolbarStatusButton, triggerSelectionHaptic } from "../../ui";

type HeaderItem = NonNullable<
  NonNullable<NavPageProps["ios"]>["headerRightItems"]
>[number];

export function standardMobileHeaderRightItems(
  extraItems: HeaderItem[] = [],
): HeaderItem[] {
  const running = coreStatus().running;
  const busy = busyAction() === "start" || busyAction() === "stop";
  return [
    {
      key: "core-toggle",
      symbol: running ? "stop.circle.fill" : "play.circle.fill",
      title: running ? t("status.running") : t("status.stopped"),
      label: running ? t("dashboard.stopProxy") : t("dashboard.startProxy"),
      disabled: busy,
      sharesBackground: false,
      onPress: () => {
        triggerSelectionHaptic();
        void toggleCoreRunning();
      },
    },
    {
      key: "refresh-status",
      symbol: "arrow.clockwise",
      label: t("nav.refreshStatus"),
      onPress: handleToolbarRefresh,
    },
    ...extraItems,
  ];
}

export function StandardHeaderActionsFallback(props: { extraRight?: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-2">
      {props.extraRight}
      <IconButton
        icon="refresh"
        accessibilityLabel={t("nav.refreshStatus")}
        onPress={handleToolbarRefresh}
      />
      <ToolbarStatusButton
        running={coreStatus().running}
        busy={busyAction() === "start" || busyAction() === "stop"}
        onPress={() => {
          triggerSelectionHaptic();
          void toggleCoreRunning();
        }}
      />
    </View>
  );
}
