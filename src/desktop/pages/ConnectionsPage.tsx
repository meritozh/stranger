import { Clipboard, Scroll, Text, View } from "nsh";
import { Button, DataTable } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes } from "../../api/native";
import { ConnectionInspectorBoxes } from "../../components/ConnectionInspectorBoxes";
import {
  type ConnectionTableRow,
  createConnectionsController,
  type GroupMode,
  hostDisplayName,
  processDisplayName,
  type StatusFilter,
} from "../../features/connections";
import {
  connections,
  connectionsPaused,
  connectionsTotals,
  openQuickRuleModal,
  showToast,
  supportsProcessRouting,
} from "../../store/appStore";
import {
  ActionButton,
  type ContextMenuEntry,
  EmptyState,
  Icon,
  openTableContextMenu,
  RowContextMenu,
  SegmentedControl,
  StatusPill,
  TextField,
} from "../../ui";

export function ConnectionsPage() {
  const ctrl = createConnectionsController();

  return (
    <View class="flex-1 min-h-0 flex-row border-t border-border">
      <View class="w-[232px] border-r border-border bg-card/45 flex-col">
        <View class="h-12 px-2.5 justify-center border-b border-border">
          <If
            when={supportsProcessRouting}
            else={
              <Text class="px-1.5 text-xs font-semibold text-muted-foreground">
                {t("connections.facetHosts")}
              </Text>
            }
          >
            <SegmentedControl<GroupMode>
              compact
              fullWidth
              options={[
                { value: "process", label: t("connections.byProcess") },
                { value: "host", label: t("connections.byHost") },
              ]}
              value={ctrl.groupMode}
              onChange={(m) => {
                ctrl.groupMode.set(m);
                ctrl.selectedGroupKey.set(null);
              }}
            />
          </If>
        </View>

        <Scroll class="flex-1" contentClass="p-2 gap-0.5">
          <Text class="px-2.5 pt-1 pb-1 text-[11px] font-semibold text-muted-foreground">
            {ctrl.groupMode() === "process"
              ? t("connections.facetProcesses")
              : t("connections.facetHosts")}
          </Text>

          <Button
            selected={ctrl.selectedGroupKey() === null}
            onPress={() => ctrl.selectedGroupKey.set(null)}
            class={`h-8 flex-row items-center justify-between rounded-(--radius) px-2.5 transition-colors duration-150 ${
              ctrl.selectedGroupKey() === null ? "bg-primary" : "hover:bg-accent"
            }`}
          >
            <Text
              class={`text-xs ${
                ctrl.selectedGroupKey() === null
                  ? "font-semibold text-primary-foreground"
                  : "font-medium text-foreground"
              }`}
            >
              {t("common.all")}
            </Text>
            <Text
              class={`text-[11px] tabular-nums ${
                ctrl.selectedGroupKey() === null
                  ? "text-primary-foreground/90"
                  : "text-muted-foreground"
              }`}
            >
              {String(connections().length)}
            </Text>
          </Button>

          <Each of={ctrl.groupFacets()} key={(f) => f.name}>
            {(facet) => {
              const isSel = () => ctrl.selectedGroupKey() === facet().name;
              const buildSidebarMenu = (): ContextMenuEntry[] => {
                const name = facet().name;
                if (ctrl.groupMode() === "process") {
                  return [
                    {
                      type: "item",
                      id: "rule-proc",
                      label: t("contextMenu.addRuleProcess"),
                      icon: "plus",
                      onSelect: () =>
                        openQuickRuleModal({ ruleType: "PROCESS-NAME", payload: name }),
                    },
                    { type: "separator", id: "sep-1" },
                    {
                      type: "item",
                      id: "direct-proc",
                      label: t("contextMenu.quickDirect"),
                      onSelect: () =>
                        openQuickRuleModal({
                          ruleType: "PROCESS-NAME",
                          payload: name,
                          target: "DIRECT",
                        }),
                    },
                    {
                      type: "item",
                      id: "reject-proc",
                      label: t("contextMenu.quickReject"),
                      onSelect: () =>
                        openQuickRuleModal({
                          ruleType: "PROCESS-NAME",
                          payload: name,
                          target: "REJECT",
                        }),
                    },
                    { type: "separator", id: "sep-2" },
                    {
                      type: "item",
                      id: "copy-proc",
                      label: t("contextMenu.copyProcess"),
                      onSelect: () => {
                        void Clipboard.writeText(name);
                        showToast(t("contextMenu.copied", { value: name }), "info");
                      },
                    },
                  ];
                }
                return [
                  {
                    type: "item",
                    id: "rule-suffix",
                    label: t("contextMenu.addRuleDomainSuffix"),
                    icon: "plus",
                    onSelect: () =>
                      openQuickRuleModal({ ruleType: "DOMAIN-SUFFIX", payload: name }),
                  },
                  {
                    type: "item",
                    id: "rule-exact",
                    label: t("contextMenu.addRuleDomain"),
                    icon: "plus",
                    onSelect: () =>
                      openQuickRuleModal({ ruleType: "DOMAIN", payload: name }),
                  },
                  { type: "separator", id: "sep-1" },
                  {
                    type: "item",
                    id: "direct-host",
                    label: t("contextMenu.quickDirect"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "DOMAIN-SUFFIX",
                        payload: name,
                        target: "DIRECT",
                      }),
                  },
                  {
                    type: "item",
                    id: "reject-host",
                    label: t("contextMenu.quickReject"),
                    onSelect: () =>
                      openQuickRuleModal({
                        ruleType: "DOMAIN-SUFFIX",
                        payload: name,
                        target: "REJECT",
                      }),
                  },
                  { type: "separator", id: "sep-2" },
                  {
                    type: "item",
                    id: "copy-host",
                    label: t("contextMenu.copyHost"),
                    onSelect: () => {
                      void Clipboard.writeText(name);
                      showToast(t("contextMenu.copied", { value: name }), "info");
                    },
                  },
                ];
              };

              return (
                <RowContextMenu
                  items={buildSidebarMenu}
                  trigger={
                    <Button
                      selected={isSel()}
                      onPress={() => ctrl.selectedGroupKey.set(facet().name)}
                      class={`h-8 flex-row items-center justify-between gap-2 rounded-(--radius) px-2.5 transition-colors duration-150 ${
                        isSel() ? "bg-primary" : "hover:bg-accent"
                      }`}
                    >
                      <View class="flex-row items-center gap-2 flex-1 min-w-0">
                        <Icon
                          name={ctrl.groupMode() === "process" ? "layers" : "globe"}
                          size={13}
                          tone={isSel() ? "primaryForeground" : "muted"}
                        />
                        <Text
                          class={`flex-1 line-clamp-1 text-xs ${
                            isSel()
                              ? "font-semibold text-primary-foreground"
                              : "text-foreground"
                          }`}
                        >
                          {facet().name}
                        </Text>
                      </View>
                      <Text
                        class={`text-[11px] tabular-nums ${
                          isSel() ? "text-primary-foreground/90" : "text-muted-foreground"
                        }`}
                      >
                        {String(facet().total)}
                      </Text>
                    </Button>
                  }
                />
              );
            }}
          </Each>
        </Scroll>

        <View class="h-[58px] px-4 justify-center border-t border-border gap-1.5">
          <Text class="text-[11px] text-muted-foreground tabular-nums">
            {t("connections.totalDown", { bytes: formatBytes(connectionsTotals().down) })}
          </Text>
          <Text class="text-[11px] text-muted-foreground tabular-nums">
            {t("connections.totalUp", { bytes: formatBytes(connectionsTotals().up) })}
          </Text>
        </View>
      </View>

      <View class="flex-1 min-w-0 min-h-0">
        <View class="min-h-12 py-2 px-4 flex-row items-center justify-between flex-wrap gap-2.5 border-b border-border">
          <SegmentedControl<StatusFilter>
            compact
            options={[
              { value: "all", label: t("common.all") },
              {
                value: "active",
                label: t("connections.filterActive", { count: ctrl.activeCount() }),
              },
              {
                value: "closed",
                label: t("connections.filterClosed", { count: ctrl.closedCount() }),
              },
            ]}
            value={ctrl.statusFilter}
            onChange={(v) => ctrl.statusFilter.set(v)}
          />

          <View class="flex-row items-center gap-2 flex-1 justify-end flex-wrap">
            <TextField
              search
              value={ctrl.query()}
              onChange={(v) => ctrl.query.set(v)}
              placeholder={
                supportsProcessRouting
                  ? t("connections.searchPlaceholder")
                  : t("connections.searchPlaceholderHostOnly")
              }
              class="flex-1 min-w-[140px] max-w-[260px]"
            />
            <ActionButton
              label={
                connectionsPaused() ? t("connections.resume") : t("connections.pause")
              }
              icon={connectionsPaused() ? "play" : "stop"}
              size="sm"
              onPress={() => connectionsPaused.update((v) => !v)}
            />
            <If when={ctrl.closedCount() > 0}>
              <ActionButton
                label={t("connections.clearHistory")}
                size="sm"
                onPress={() => void ctrl.handleClearClosed()}
              />
            </If>
            <ActionButton
              label={t("connections.closeAll")}
              variant="danger"
              size="sm"
              onPress={() => void ctrl.handleCloseAll()}
            />
          </View>
        </View>

        <View class="flex-1 min-h-0">
          <DataTable<ConnectionTableRow>
            columns={ctrl.tableColumns()}
            data={ctrl.tableRows()}
            stripe
            resizableColumns
            rowSelectable
            columnSelectable={false}
            rowHeight={28}
            headerHeight={30}
            fontSize={12}
            sort={ctrl.sort()}
            selection={
              ctrl.selectedRowIndex() >= 0 ? { row: ctrl.selectedRowIndex() } : null
            }
            onSortChange={({ sort: next }) => ctrl.sort.set(next)}
            onRowPress={({ row }) => {
              const item = ctrl.filteredConnections()[row];
              if (item) ctrl.selectedConnId.set(item.id);
            }}
            onContextMenu={({ row, x, y }) => {
              if (row == null) return;
              const conn = ctrl.filteredConnections()[row];
              if (!conn) return;
              ctrl.selectedConnId.set(conn.id);
              const host = hostDisplayName(conn);
              const proc = conn.metadata.process ? processDisplayName(conn) : "";
              const menuItems: ContextMenuEntry[] = [
                {
                  type: "item",
                  id: "rule-host-suffix",
                  label: t("contextMenu.addRuleDomainSuffix"),
                  icon: "plus",
                  onSelect: () =>
                    openQuickRuleModal({ ruleType: "DOMAIN-SUFFIX", payload: host }),
                },
                {
                  type: "item",
                  id: "rule-host-exact",
                  label: t("contextMenu.addRuleDomain"),
                  icon: "plus",
                  onSelect: () =>
                    openQuickRuleModal({ ruleType: "DOMAIN", payload: host }),
                },
              ];
              if (supportsProcessRouting && proc) {
                menuItems.push({
                  type: "item",
                  id: "rule-proc",
                  label: t("contextMenu.addRuleProcess"),
                  icon: "plus",
                  onSelect: () =>
                    openQuickRuleModal({ ruleType: "PROCESS-NAME", payload: proc }),
                });
              }
              menuItems.push(
                { type: "separator", id: "sep-quick" },
                {
                  type: "item",
                  id: "quick-direct",
                  label: t("contextMenu.quickDirect"),
                  onSelect: () =>
                    openQuickRuleModal({
                      ruleType: "DOMAIN-SUFFIX",
                      payload: host,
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
                      payload: host,
                      target: "REJECT",
                    }),
                },
                { type: "separator", id: "sep-copy" },
                {
                  type: "item",
                  id: "copy-host",
                  label: t("contextMenu.copyHost"),
                  onSelect: () => {
                    void Clipboard.writeText(host);
                    showToast(t("contextMenu.copied", { value: host }), "info");
                  },
                },
              );
              if (conn.status === "active") {
                menuItems.push(
                  { type: "separator", id: "sep-close" },
                  {
                    type: "item",
                    id: "close-conn",
                    label: t("connections.closeOne"),
                    destructive: true,
                    onSelect: () => void ctrl.handleCloseOne(conn.id),
                  },
                );
              }
              openTableContextMenu(x, y, menuItems);
            }}
            onSelectionChange={({ selection }) => {
              if (selection && typeof selection.row === "number") {
                const item = ctrl.filteredConnections()[selection.row];
                if (item) ctrl.selectedConnId.set(item.id);
              } else {
                ctrl.selectedConnId.set(null);
              }
            }}
            classes={{
              root: "flex-1 bg-background",
              header: "bg-card/60 border-b border-border",
              headerCell: "px-2.5 text-[11px] font-semibold text-muted-foreground",
              row: "border-b border-border/50",
              rowOdd: "bg-card/40",
              rowHover: "bg-accent/70",
              rowSelected: "bg-primary text-primary-foreground",
              cell: "px-2.5 text-xs tabular-nums",
              empty: "flex-1 items-center justify-center p-8",
            }}
            empty={
              <EmptyState
                icon="activity"
                title={t("connections.emptyTitle")}
                description={
                  supportsProcessRouting
                    ? t("connections.emptyDesc")
                    : t("connections.emptyDescHostOnly")
                }
              />
            }
            class="flex-1"
          />
        </View>

        <If when={ctrl.selectedConn()}>
          {(conn) => (
            <View class="border-t border-border bg-card px-5 py-3.5 gap-3">
              <View class="flex-row items-center justify-between gap-3 flex-wrap">
                <View class="flex-row items-center gap-2.5 flex-1 min-w-[200px]">
                  <View class="size-8 rounded-(--radius) bg-surface-elevated border border-border items-center justify-center">
                    <Icon name="activity" size={15} tone="primary" />
                  </View>
                  <View class="flex-1 min-w-0 gap-0.5">
                    <View class="flex-row items-center gap-2">
                      <Text class="line-clamp-1 text-[14px] font-semibold text-foreground">
                        {supportsProcessRouting
                          ? processDisplayName(conn())
                          : hostDisplayName(conn())}
                      </Text>
                      <StatusPill
                        label={
                          conn().status === "active"
                            ? t("status.active")
                            : t("status.closed")
                        }
                        tone={conn().status === "active" ? "success" : "neutral"}
                      />
                      <Text class="text-[11px] text-muted-foreground tabular-nums">
                        #{conn().seq}
                      </Text>
                    </View>
                    <Text
                      class="line-clamp-1 text-xs text-muted-foreground"
                      style={{ fontFamily: "Menlo" }}
                    >
                      {supportsProcessRouting
                        ? `${hostDisplayName(conn())}:${conn().metadata.destinationPort || "-"}`
                        : `${conn().metadata.destinationIP || "-"}:${conn().metadata.destinationPort || "-"} · ${(conn().metadata.network || "TCP").toUpperCase()}`}
                    </Text>
                  </View>
                </View>

                <View class="flex-row items-center gap-2 flex-wrap">
                  <ActionButton
                    label={t("customRules.ruleForHost")}
                    icon="plus"
                    size="sm"
                    onPress={() =>
                      openQuickRuleModal({
                        ruleType: "DOMAIN-SUFFIX",
                        payload: hostDisplayName(conn()),
                      })
                    }
                  />
                  <If when={supportsProcessRouting && Boolean(conn().metadata.process)}>
                    <ActionButton
                      label={t("customRules.ruleForProcess")}
                      icon="plus"
                      size="sm"
                      onPress={() =>
                        openQuickRuleModal({
                          ruleType: "PROCESS-NAME",
                          payload: processDisplayName(conn()),
                        })
                      }
                    />
                  </If>
                  <If when={conn().status === "active"}>
                    <ActionButton
                      label={t("connections.closeOne")}
                      variant="danger"
                      size="sm"
                      onPress={() => void ctrl.handleCloseOne(conn().id)}
                    />
                  </If>
                  <ActionButton
                    label={t("connections.hideInspector")}
                    variant="ghost"
                    size="sm"
                    onPress={() => ctrl.selectedConnId.set(null)}
                  />
                </View>
              </View>

              <Scroll style={{ maxHeight: 220 }} contentClass="flex-row flex-wrap gap-2.5">
                <ConnectionInspectorBoxes conn={conn} wide />
              </Scroll>
            </View>
          )}
        </If>
      </View>
    </View>
  );
}
