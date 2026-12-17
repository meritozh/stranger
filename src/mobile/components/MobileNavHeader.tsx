import { type JSX, View } from "nsh";
import { type NavPageProps } from "nsh/base";
import { t } from "nsh/i18n";
import {
  coreStatus,
  coreTransition,
  handleToolbarRefresh,
  isCoreBusy,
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
  const transition = coreTransition();
  const busy = transition !== null;
  return [
    {
      key: "core-toggle",
      symbol:
        transition === "starting"
          ? "play.circle.fill"
          : transition === "stopping"
            ? "stop.circle.fill"
            : running
              ? "stop.circle.fill"
              : "play.circle.fill",
      title:
        transition === "starting"
          ? t("status.starting")
          : transition === "stopping"
            ? t("status.stopping")
            : running
              ? t("status.running")
              : t("status.stopped"),
      label:
        transition === "starting"
          ? t("status.starting")
          : transition === "stopping"
            ? t("status.stopping")
            : running
              ? t("dashboard.stopProxy")
              : t("dashboard.startProxy"),
      disabled: busy,
      sharesBackground: false,
      onPress: () => {
        if (isCoreBusy()) return;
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
        testID="toolbar-core-toggle"
        running={coreStatus().running}
        busy={isCoreBusy()}
        transition={coreTransition()}
        onPress={() => {
          triggerSelectionHaptic();
          void toggleCoreRunning();
        }}
      />
    </View>
  );
}
