import { Image, token } from "nsh";
import type { ImageAsset } from "nsh";
import activitySvg from "../../assets/icons/activity.svg";
import arrowDownSvg from "../../assets/icons/arrow-down.svg";
import arrowUpSvg from "../../assets/icons/arrow-up.svg";
import barChartSvg from "../../assets/icons/bar-chart.svg";
import boltSvg from "../../assets/icons/bolt.svg";
import chevronDownSvg from "../../assets/icons/chevron-down.svg";
import chevronLeftSvg from "../../assets/icons/chevron-left.svg";
import chevronRightSvg from "../../assets/icons/chevron-right.svg";
import ellipsisSvg from "../../assets/icons/ellipsis.svg";
import filterSvg from "../../assets/icons/filter.svg";
import gaugeSvg from "../../assets/icons/gauge.svg";
import globeSvg from "../../assets/icons/globe.svg";
import layersSvg from "../../assets/icons/layers.svg";
import networkSvg from "../../assets/icons/network.svg";
import playSvg from "../../assets/icons/play.svg";
import plusSvg from "../../assets/icons/plus.svg";
import refreshSvg from "../../assets/icons/refresh.svg";
import searchSvg from "../../assets/icons/search.svg";
import settingsSvg from "../../assets/icons/settings.svg";
import shieldSvg from "../../assets/icons/shield.svg";
import sidebarSvg from "../../assets/icons/sidebar.svg";
import stopSvg from "../../assets/icons/stop.svg";
import terminalSvg from "../../assets/icons/terminal.svg";
import wrenchSvg from "../../assets/icons/wrench.svg";
import xSvg from "../../assets/icons/x.svg";

export type IconName =
  | "gauge"
  | "network"
  | "layers"
  | "activity"
  | "filter"
  | "wrench"
  | "settings"
  | "sidebar"
  | "refresh"
  | "plus"
  | "search"
  | "chevronDown"
  | "chevronLeft"
  | "chevronRight"
  | "arrowDown"
  | "arrowUp"
  | "barChart"
  | "bolt"
  | "shield"
  | "globe"
  | "ellipsis"
  | "play"
  | "stop"
  | "terminal"
  | "x";

export type IconTone =
  | "foreground"
  | "muted"
  | "primary"
  | "primaryForeground"
  | "success"
  | "warning"
  | "destructive";

const ICON_MAP: Record<IconName, ImageAsset> = {
  gauge: gaugeSvg,
  network: networkSvg,
  layers: layersSvg,
  activity: activitySvg,
  filter: filterSvg,
  wrench: wrenchSvg,
  settings: settingsSvg,
  sidebar: sidebarSvg,
  refresh: refreshSvg,
  plus: plusSvg,
  search: searchSvg,
  chevronDown: chevronDownSvg,
  chevronLeft: chevronLeftSvg,
  chevronRight: chevronRightSvg,
  arrowDown: arrowDownSvg,
  arrowUp: arrowUpSvg,
  barChart: barChartSvg,
  bolt: boltSvg,
  shield: shieldSvg,
  globe: globeSvg,
  ellipsis: ellipsisSvg,
  play: playSvg,
  stop: stopSvg,
  terminal: terminalSvg,
  x: xSvg,
};

function resolveToneColor(tone: IconTone): string {
  switch (tone) {
    case "primary":
      return token("primary");
    case "primaryForeground":
      return token("primary-foreground");
    case "muted":
      return token("muted-foreground");
    case "success":
      return token("success");
    case "warning":
      return token("warning");
    case "destructive":
      return token("destructive");
    default:
      return token("foreground");
  }
}

export function Icon(props: {
  name: IconName;
  size?: number;
  tone?: IconTone;
  class?: string;
}) {
  const size = () => props.size ?? 16;
  return (
    <Image
      src={ICON_MAP[props.name]}
      class={props.class}
      style={{
        width: size(),
        height: size(),
        tintColor: resolveToneColor(props.tone ?? "foreground"),
      }}
    />
  );
}