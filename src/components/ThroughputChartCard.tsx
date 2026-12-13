import { Text, View } from "nsh";
import { Area, Grid, Line, Plot, PlotAxis } from "nsh/base/plot";
import { t } from "nsh/i18n";
import { formatSpeed } from "../api/native";
import type { ThroughputPoint } from "../features/dashboard";
import { Card, Icon, SectionHeader } from "../ui";

export function ThroughputChartCard(props: {
  downSpeed: number;
  upSpeed: number;
  data: ThroughputPoint[];
  maxY: number;
}) {
  return (
    <Card>
      <SectionHeader
        title={t("dashboard.throughputTitle")}
        subtitle={t("dashboard.throughputSub")}
        right={
          <View class="flex-row items-center gap-3">
            <View class="flex-row items-center gap-1">
              <Icon name="arrowDown" size={12} tone="primary" />
              <Text class="text-xs font-semibold text-primary tabular-nums">
                {formatSpeed(props.downSpeed)}
              </Text>
            </View>
            <View class="flex-row items-center gap-1">
              <Icon name="arrowUp" size={12} tone="success" />
              <Text class="text-xs font-semibold text-success tabular-nums">
                {formatSpeed(props.upSpeed)}
              </Text>
            </View>
          </View>
        }
      />
      <View class="pl-9 pr-1 pt-2 pb-1">
        <Plot
          data={props.data}
          x="idx"
          y="downKb"
          yScale={{ type: "linear", domain: [0, props.maxY] }}
          accessibilityLabel={t("dashboard.throughputA11y")}
          class="h-32 w-full"
        >
          <Grid
            y={[0, Math.round(props.maxY / 2), props.maxY]}
            class="stroke-border"
          />
          <PlotAxis
            placement="left"
            labelPlacement="outside"
            tickValues={[0, Math.round(props.maxY / 2), props.maxY]}
            labelClass="text-[11px] text-muted-foreground pr-2 tabular-nums"
          />
          <Area y1="downKb" class="fill-chart-1/18" />
          <Line y="downKb" class="stroke-chart-1 stroke-2" />
          <Line y="upKb" class="stroke-chart-2 stroke-2" />
        </Plot>
      </View>
    </Card>
  );
}
