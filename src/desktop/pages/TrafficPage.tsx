import { Clipboard, Text, View } from "nsh";
import { DataTable } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes } from "../../api/native";
import {
  createTrafficController,
  type GroupBy,
  type RangeOption,
  type TrafficTableRow,
} from "../../features/traffic";
import { openQuickRuleModal, showToast, supportsProcessRouting } from "../../store/appStore";
import {
  ActionButton,
  type ContextMenuEntry,
  EmptyState,
  MetricTile,
  openTableContextMenu,
  SegmentedControl,
  TextField,
} from "../../ui";

export function TrafficPage() {
  const ctrl = createTrafficController();

  return (
    <View class="flex-1 min-h-0 border-t border-border">
      <View class="min-h-12 py-2 px-6 flex-row items-center justify-between flex-wrap gap-2.5 border-b border-border">
        <View class="flex-row items-center gap-2.5 flex-wrap">
          <SegmentedControl<RangeOption>
            compact
            options={[
              { value: "1", label: t("traffic.range1d") },
              { value: "3", label: t("traffic.range3d") },
              { value: "7", label: t("traffic.range7d") },
            ]}
            value={ctrl.range}
            onChange={(v) => {
              ctrl.selectedName.set(null);
              ctrl.range.set(v);
            }}
          />

          <If when={supportsProcessRouting}>
            <SegmentedControl<GroupBy>
              compact
              options={[
                { value: "host", label: t("traffic.byHost") },
                { value: "process", label: t("traffic.byProcess") },
              ]}
              value={ctrl.groupBy}
              onChange={(v) => {
                ctrl.selectedName.set(null);
                ctrl.groupBy.set(v);
              }}
            />
          </If>
        </View>

        <View class="flex-row items-center gap-2 flex-1 justify-end">
          <TextField
            search
            value={ctrl.query()}
            onChange={(v) => ctrl.query.set(v)}
            placeholder={
              supportsProcessRouting
                ? t("traffic.searchPlaceholder")
                : t("traffic.searchPlaceholderHostOnly")
            }
            class="flex-1 min-w-[140px] max-w-[220px]"
          />
          <ActionButton
            label={t("common.refresh")}
            icon="refresh"
            size="sm"
            busy={ctrl.loading()}
            onPress={() => void ctrl.fetchStats(false)}
          />
          <ActionButton
            label={t("traffic.clearStats")}
            variant="danger"
            size="sm"
            onPress={() => void ctrl.handleClear()}
          />
        </View>
      </View>

      <View class="px-6 py-3 flex-row flex-wrap gap-3 border-b border-border bg-card/35">
        <MetricTile
          label={t("traffic.summaryTotal")}
          value={formatBytes(ctrl.report().totalBytes)}
          sub={t("traffic.summaryConnections", {
            count: ctrl.report().totalConnections,
          })}
          icon="barChart"
        />
        <MetricTile
          label={t("traffic.summaryDownload")}
          value={formatBytes(ctrl.report().totalDownload)}
          icon="arrowDown"
        />
        <MetricTile
          label={t("traffic.summaryUpload")}
          value={formatBytes(ctrl.report().totalUpload)}
          icon="arrowUp"
        />
      </View>

      <View class="flex-1 min-h-0">
        <DataTable<TrafficTableRow>
          columns={ctrl.columns()}
          data={ctrl.rows()}
          stripe
          resizableColumns
          rowSelectable
          columnSelectable={false}
          rowHeight={30}
          headerHeight={32}
          fontSize={12}
          sort={ctrl.sort()}
          selection={
            ctrl.selectedRowIndex() >= 0 ? { row: ctrl.selectedRowIndex() } : null
          }
          onSortChange={({ sort: next }) => ctrl.sort.set(next)}
          onRowPress={({ row }) => {
            const item = ctrl.report().items[row];
            if (item) ctrl.selectedName.set(item.name);
          }}
          onContextMenu={({ row, x, y }) => {
            if (row == null) return;
            const item = ctrl.report().items[row];
            if (!item) return;
            ctrl.selectedName.set(item.name);
            const isHost = ctrl.isHostMode();
            const menuItems: ContextMenuEntry[] = isHost
              ? [
                  {
                    type: "item",
                    id: "rule-host-suffix",
                    label: t("contextMenu.addRuleDomainSuffix"),
                    icon: "plus",
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "DOMAIN-SUFFIX",
                        payload: item.name,
                      }),
                  },
                  {
                    type: "item",
                    id: "rule-host-exact",
                    label: t("contextMenu.addRuleDomain"),
                    icon: "plus",
                    onSelect: () =>
                      openQuickRuleModal({ ruleType: "DOMAIN", payload: item.name }),
                  },
                  { type: "separator", id: "sep-quick" },
                  {
                    type: "item",
                    id: "quick-direct",
                    label: t("contextMenu.quickDirect"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "DOMAIN-SUFFIX",
                        payload: item.name,
                        target: "DIRECT",
                      }),
                  },
                  {
                    type: "item",
                    id: "quick-reject",
                    label: t("contextMenu.quickReject"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "DOMAIN-SUFFIX",
                        payload: item.name,
                        target: "REJECT",
                      }),
                  },
                  { type: "separator", id: "sep-copy" },
                  {
                    type: "item",
                    id: "copy-host",
                    label: t("contextMenu.copyHost"),
                    onSelect: () => {
                      void Clipboard.writeText(item.name);
                      showToast(t("contextMenu.copied", { value: item.name }), "info");
                    },
                  },
                ]
              : [
                  {
                    type: "item",
                    id: "rule-proc",
                    label: t("contextMenu.addRuleProcess"),
                    icon: "plus",
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "PROCESS-NAME",
                        payload: item.name,
                      }),
                  },
                  { type: "separator", id: "sep-quick" },
                  {
                    type: "item",
                    id: "quick-direct",
                    label: t("contextMenu.quickDirect"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "PROCESS-NAME",
                        payload: item.name,
                        target: "DIRECT",
                      }),
                  },
                  {
                    type: "item",
                    id: "quick-reject",
                    label: t("contextMenu.quickReject"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "PROCESS-NAME",
                        payload: item.name,
                        target: "REJECT",
                      }),
                  },
                  { type: "separator", id: "sep-copy" },
                  {
                    type: "item",
                    id: "copy-proc",
                    label: t("contextMenu.copyProcess"),
                    onSelect: () => {
                      void Clipboard.writeText(item.name);
                      showToast(t("contextMenu.copied", { value: item.name }), "info");
                    },
                  },
                ];
            openTableContextMenu(x, y, menuItems);
          }}
          onSelectionChange={({ selection }) => {
            if (selection && typeof selection.row === "number") {
              const item = ctrl.report().items[selection.row];
              if (item) ctrl.selectedName.set(item.name);
            } else {
              ctrl.selectedName.set(null);
            }
          }}
          classes={{
            root: "flex-1 bg-background",
            header: "bg-card/60 border-b border-border",
            headerCell: "px-3 text-[11px] font-semibold text-muted-foreground",
            row: "border-b border-border/50",
            rowOdd: "bg-card/40",
            rowHover: "bg-accent/70",
            rowSelected: "bg-primary text-primary-foreground",
            cell: "px-3 text-xs tabular-nums",
            empty: "flex-1 items-center justify-center p-8",
          }}
          empty={
            <EmptyState
              icon="barChart"
              title={t("traffic.emptyTitle")}
              description={
                supportsProcessRouting
                  ? t("traffic.emptyDesc")
                  : t("traffic.emptyDescHostOnly")
              }
            />
          }
          class="flex-1"
        />
      </View>

      <If when={ctrl.selectedItem()}>
        {(item) => (
          <View class="border-t border-border bg-card px-6 py-3 flex-row items-center justify-between gap-3 flex-wrap">
            <View class="gap-0.5 flex-1 min-w-[200px]">
              <Text class="text-[13px] font-semibold text-foreground">{item().name}</Text>
              <Text class="text-xs text-muted-foreground tabular-nums">
                {t("traffic.colTotal")} {formatBytes(item().total)} ({item().sharePct.toFixed(1)}
                %) · ↓ {formatBytes(item().download)} · ↑ {formatBytes(item().upload)} ·{" "}
                {t("traffic.summaryConnections", { count: item().connections })}
              </Text>
            </View>
            <View class="flex-row items-center gap-2 flex-wrap">
              <ActionButton
                label={t("customRules.addRuleFromTraffic")}
                icon="plus"
                variant="primary"
                size="sm"
                onPress={() =>
                  openQuickRuleModal({
                    ruleType: ctrl.isHostMode() ? "DOMAIN-SUFFIX" : "PROCESS-NAME",
                    payload: item().name,
                  })
                }
              />
              <ActionButton
                label={t("traffic.copyRuleDirect")}
                size="sm"
                onPress={() => void ctrl.copyRuleSnippet("DIRECT")}
              />
              <ActionButton
                label={t("traffic.copyRuleReject")}
                variant="danger"
                size="sm"
                onPress={() => void ctrl.copyRuleSnippet("REJECT")}
              />
            </View>
          </View>
        )}
      </If>
    </View>
  );
}
