import { Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatBytes, formatSpeed } from "../api/native";
import { formatClock, processDisplayName } from "../features/connections";
import { supportsProcessRouting } from "../store/appStore";
import type { ConnectionItem } from "../types";
import { DetailRow } from "../ui";

export function InspectorBox(props: {
  title: string;
  wide?: boolean;
  children: any;
}) {
  return (
    <View
      class={`${
        props.wide ? "flex-1 min-w-[200px]" : ""
      } rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1`}
    >
      <Text class="text-[11px] font-semibold uppercase text-muted-foreground pb-0.5">
        {props.title}
      </Text>
      {props.children}
    </View>
  );
}

export function ConnectionInspectorBoxes(props: {
  conn: () => ConnectionItem;
  wide?: boolean;
}) {
  return (
    <>
      <InspectorBox title={t("connections.boxInfo")} wide={props.wide}>
        <DetailRow
          label={t("connections.inboundType")}
          value={(props.conn().metadata.type || "TUN").toUpperCase()}
        />
        <DetailRow
          label={t("connections.networkProto")}
          value={(props.conn().metadata.network || "TCP").toUpperCase()}
        />
        <DetailRow label={t("connections.startTime")} value={formatClock(props.conn().start)} />
      </InspectorBox>

      <InspectorBox title={t("connections.boxTraffic")} wide={props.wide}>
        <DetailRow
          label={t("connections.liveSpeed")}
          value={`↑ ${formatSpeed(props.conn().uploadSpeed)} · ↓ ${formatSpeed(props.conn().downloadSpeed)}`}
        />
        <DetailRow
          label={t("connections.peakSpeed")}
          value={`↑ ${formatSpeed(props.conn().maxUploadSpeed)} · ↓ ${formatSpeed(props.conn().maxDownloadSpeed)}`}
        />
        <DetailRow
          label={t("connections.totalTraffic")}
          value={`↑ ${formatBytes(props.conn().upload)} · ↓ ${formatBytes(props.conn().download)}`}
        />
      </InspectorBox>

      <InspectorBox title={t("connections.boxRouting")} wide={props.wide}>
        <DetailRow
          label={t("connections.matchedRule")}
          value={
            props.conn().rulePayload
              ? `${props.conn().rule} (${props.conn().rulePayload})`
              : props.conn().rule || "MATCH"
          }
        />
        <DetailRow
          label={t("connections.proxyChain")}
          value={[...props.conn().chains].reverse().join(" → ") || "DIRECT"}
        />
        <DetailRow
          label={t("connections.dnsMode")}
          value={props.conn().metadata.dnsMode || "-"}
        />
      </InspectorBox>

      <InspectorBox title={t("connections.boxAddress")} wide={props.wide}>
        <DetailRow
          label={t("connections.sourceAddr")}
          value={`${props.conn().metadata.sourceIP || "-"}:${props.conn().metadata.sourcePort || "-"}`}
        />
        <DetailRow
          label={t("connections.destIp")}
          value={`${props.conn().metadata.destinationIP || "-"}:${props.conn().metadata.destinationPort || "-"}`}
        />
        <If when={supportsProcessRouting}>
          <DetailRow
            label={t("connections.processPath")}
            value={props.conn().metadata.processPath || processDisplayName(props.conn())}
          />
        </If>
      </InspectorBox>
    </>
  );
}
