import { Clipboard, List, safeAreaInsets, Scroll, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes, formatSpeed } from "../../api/native";
import { ConnectionInspectorBoxes } from "../../components/ConnectionInspectorBoxes";
import {
  createConnectionsController,
  formatClock,
  formatRuleSummary,
  hostDisplayName,
  type StatusFilter,
} from "../../features/connections";
import {
  connectionsPaused,
  connectionsTotals,
  openQuickRuleModal,
  showToast,
  supportsProcessRouting,
} from "../../store/appStore";
import type { ConnectionItem } from "../../types";
import {
  ActionButton,
  BottomSheet,
  EmptyState,
  Icon,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SegmentedControl,
  SelectField,
  StatusPill,
  TextField,
  triggerSelectionHaptic,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

export function ConnectionsPage() {
  const insets = safeAreaInsets();
  const ctrl = createConnectionsController();

  return (
    <NavPage
      title={t("nav.connections")}
      headerLargeTitle={false}
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
        <View class="px-4 py-2.5 gap-2.5 border-b border-border">
          <SegmentedControl<StatusFilter>
            compact
            fullWidth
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

          <View class="flex-row items-center gap-2">
            <TextField
              search
              returnKeyType="search"
              value={ctrl.query()}
              onChange={(v) => ctrl.query.set(v)}
              placeholder={
                supportsProcessRouting
                  ? t("connections.searchPlaceholder")
                  : t("connections.searchPlaceholderHostOnly")
              }
              class="flex-1 min-w-0"
            />
            <SelectField<string>
              compact
              options={[
                { value: "__ALL__", label: t("connections.allHosts") },
                ...ctrl.groupFacets()
                  .slice(0, 30)
                  .map((f) => ({ value: f.name, label: `${f.name} (${f.total})` })),
              ]}
              value={() => ctrl.selectedGroupKey() ?? "__ALL__"}
              onChange={(v) => ctrl.selectedGroupKey.set(v === "__ALL__" ? null : v)}
              accessibilityLabel={t("connections.facetHosts")}
              widthClass="w-32"
            />
          </View>

          <View class="flex-row items-center justify-between gap-2 flex-wrap">
            <Text class="text-xs text-muted-foreground tabular-nums">
              ↓ {formatBytes(connectionsTotals().down)} · ↑ {formatBytes(connectionsTotals().up)}
            </Text>
            <View class="flex-row items-center gap-1.5 flex-wrap">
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
        </View>

        <List<ConnectionItem>
          each={ctrl.filteredConnections()}
          keyExtractor={(c) => c.id}
          estimatedItemSize={84}
          keyboardDismissMode="on-drag"
          refreshing={ctrl.refreshing()}
          onRefresh={() => void ctrl.handleRefresh()}
          class="flex-1 min-h-0"
          contentClass="px-4 pt-3 gap-2.5"
          contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
          scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
          empty={
            <View class="pt-4">
              <EmptyState
                icon="activity"
                title={t("connections.emptyTitle")}
                description={
                  supportsProcessRouting
                    ? t("connections.emptyDesc")
                    : t("connections.emptyDescHostOnly")
                }
              />
            </View>
          }
        >
          {(c) => (
            <Button
              selected={ctrl.selectedConnId() === c().id}
              onPress={() => {
                triggerSelectionHaptic();
                ctrl.selectedConnId.set(c().id);
              }}
              class={`rounded-(--radius-card) border p-3.5 gap-1.5 active:bg-accent transition-colors duration-150 ${
                ctrl.selectedConnId() === c().id
                  ? "border-primary bg-primary/8"
                  : "border-border bg-card"
              }`}
            >
              <View class="flex-row items-center justify-between gap-2">
                <Text class="flex-1 min-w-0 line-clamp-1 text-[14px] font-semibold text-foreground">
                  {hostDisplayName(c())}
                </Text>
                <View class="flex-row items-center gap-1.5">
                  <StatusPill
                    label={
                      c().status === "active" ? t("status.active") : t("status.closed")
                    }
                    tone={c().status === "active" ? "success" : "neutral"}
                  />
                  <Text class="text-[11px] text-muted-foreground tabular-nums">
                    #{c().seq}
                  </Text>
                </View>
              </View>

              <View class="flex-row items-center justify-between gap-2">
                <Text class="flex-1 min-w-0 line-clamp-1 text-xs text-muted-foreground">
                  {formatRuleSummary(c())}
                </Text>
                <Text class="text-[11px] text-muted-foreground tabular-nums">
                  {(c().metadata.type || "TUN").toUpperCase()} ·{" "}
                  {(c().metadata.network || "TCP").toUpperCase()}
                </Text>
              </View>

              <View class="flex-row items-center justify-between gap-2 pt-0.5">
                <Text class="text-xs font-medium text-primary tabular-nums">
                  ↓ {formatSpeed(c().downloadSpeed)} · ↑ {formatSpeed(c().uploadSpeed)}
                </Text>
                <Text class="text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(c().download + c().upload)} · {formatClock(c().start)}
                </Text>
              </View>
            </Button>
          )}
        </List>

        <BottomSheet
          open={ctrl.selectedConn() !== null}
          onClose={() => ctrl.selectedConnId.set(null)}
          accessibilityLabel={t("connections.boxInfo")}
        >
          <If when={ctrl.selectedConn()}>
            {(conn) => (
              <View class="gap-3">
                <View class="flex-row items-center gap-2.5">
                  <View class="size-9 rounded-(--radius) bg-card border border-border items-center justify-center">
                    <Icon name="activity" size={16} tone="primary" />
                  </View>
                  <View class="flex-1 min-w-0 gap-0.5">
                    <View class="flex-row items-center gap-2">
                      <Text class="flex-1 min-w-0 line-clamp-1 text-[15px] font-semibold text-foreground">
                        {hostDisplayName(conn())}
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
                      {conn().metadata.destinationIP || "-"}:
                      {conn().metadata.destinationPort || "-"} ·{" "}
                      {(conn().metadata.network || "TCP").toUpperCase()}
                    </Text>
                  </View>
                </View>

                <Scroll
                  style={{ maxHeight: 340 }}
                  keyboardDismissMode="on-drag"
                  contentClass="gap-2.5"
                >
                  <ConnectionInspectorBoxes conn={conn} />
                </Scroll>

                <View class="gap-2">
                  <View class="flex-row items-center gap-2">
                    <View class="flex-1">
                      <ActionButton
                        fullWidth
                        label={t("customRules.ruleForHost")}
                        icon="plus"
                        variant="primary"
                        size="sm"
                        onPress={() => {
                          const h = hostDisplayName(conn());
                          ctrl.selectedConnId.set(null);
                          openQuickRuleModal({
                            ruleType: "DOMAIN-SUFFIX",
                            payload: h,
                          });
                        }}
                      />
                    </View>
                    <View class="flex-1">
                      <ActionButton
                        fullWidth
                        label={t("contextMenu.copyHost")}
                        size="sm"
                        onPress={() => {
                          const h = hostDisplayName(conn());
                          void Clipboard.writeText(h);
                          showToast(t("contextMenu.copied", { value: h }), "info");
                        }}
                      />
                    </View>
                  </View>
                  <If when={conn().status === "active"}>
                    <ActionButton
                      fullWidth
                      label={t("connections.closeOne")}
                      variant="danger"
                      size="sm"
                      onPress={() => {
                        const id = conn().id;
                        ctrl.selectedConnId.set(null);
                        void ctrl.handleCloseOne(id);
                      }}
                    />
                  </If>
                </View>
              </View>
            )}
          </If>
        </BottomSheet>
      </View>
    </NavPage>
  );
}
