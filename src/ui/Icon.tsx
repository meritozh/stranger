import { Icon as NshIcon } from "nsh-icon";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChartNoAxesColumn,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Funnel,
  Gauge,
  Globe,
  Layers,
  Network,
  PanelLeft,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Square,
  Terminal,
  Wrench,
  X,
  Zap,
} from "nsh-icon-lucide";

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

const ICON_MAP: Record<IconName, string> = {
  gauge: Gauge,
  network: Network,
  layers: Layers,
  activity: Activity,
  filter: Funnel,
  wrench: Wrench,
  settings: Settings,
  sidebar: PanelLeft,
  refresh: RefreshCw,
  plus: Plus,
  search: Search,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  arrowDown: ArrowDown,
  arrowUp: ArrowUp,
  barChart: ChartNoAxesColumn,
  bolt: Zap,
  shield: Shield,
  globe: Globe,
  ellipsis: Ellipsis,
  play: Play,
  stop: Square,
  terminal: Terminal,
  x: X,
};

function resolveToneClass(tone: IconTone): string {
  switch (tone) {
    case "primary":
      return "text-primary";
    case "primaryForeground":
      return "text-primary-foreground";
    case "muted":
      return "text-muted-foreground";
    case "success":
      return "text-success";
    case "warning":
      return "text-warning";
    case "destructive":
      return "text-destructive";
    default:
      return "text-foreground";
  }
}

export function Icon(props: {
  name: IconName;
  size?: number;
  tone?: IconTone;
  strokeWidth?: number;
  label?: string;
  class?: string;
}) {
  return (
    <NshIcon
      icon={ICON_MAP[props.name]}
      size={props.size ?? 16}
      strokeWidth={props.strokeWidth ?? 1.75}
      label={props.label}
      class={`${resolveToneClass(props.tone ?? "foreground")} ${props.class ?? ""}`.trim()}
    />
  );
}