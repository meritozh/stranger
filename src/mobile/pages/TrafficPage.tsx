import { Clipboard, List, safeAreaInsets, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes } from "../../api/native";
import { createTrafficController, type RangeOption } from "../../features/traffic";
import { openQuickRuleModal, showToast, supportsProcessRouting } from "../../store/appStore";
import type { TrafficRankItem } from "../../types";
import {
  ActionButton,
  BottomSheet,
  Card,
  DetailRow,
  EmptyState,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SegmentedControl,
  StatusPill,
  TextField,
  triggerSelectionHaptic,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

export function TrafficPage() {
  const insets = safeAreaInsets();
  const ctrl = createTrafficController();

  return (
    <NavPage
      title={t("nav.traffic")}
      headerLargeTitle={false}
      popOnSwipe
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
        <View class="px-4 py-2.5 gap-2.5 border-b border-border">
          <SegmentedControl<RangeOption>
            compact
            fullWidth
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

          <View class="flex-row items-center gap-2">
            <TextField
              search
              returnKeyType="search"
              value={ctrl.query()}
              onChange={(v) => ctrl.query.set(v)}
              placeholder={
                supportsProcessRouting
                  ? t("traffic.searchPlaceholder")
                  : t("traffic.searchPlaceholderHostOnly")
              }
              class="flex-1 min-w-0"
            />
            <ActionButton
              label={t("traffic.clearStats")}
              variant="danger"
              size="sm"
              onPress={() => void ctrl.handleClear()}
            />
          </View>
        </View>

        <View class="px-4 py-2.5 border-b border-border bg-card/35">
          <View class="flex-row gap-2">
            <View class="flex-1 min-w-0 rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
              <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                {t("traffic.summaryTotal")}
              </Text>
              <Text class="line-clamp-1 text-sm font-bold text-foreground tabular-nums">
                {formatBytes(ctrl.report().totalBytes)}
              </Text>
              <Text class="line-clamp-1 text-[10px] text-muted-foreground tabular-nums">
                {t("traffic.summaryConnections", {
                  count: ctrl.report().totalConnections,
                })}
              </Text>
            </View>

            <View class="flex-1 min-w-0 rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
              <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                {t("traffic.summaryDownload")}
              </Text>
              <Text class="line-clamp-1 text-sm font-bold text-primary tabular-nums">
                {formatBytes(ctrl.report().totalDownload)}
              </Text>
            </View>

            <View class="flex-1 min-w-0 rounded-(--radius) border border-border bg-card px-2.5 py-2 gap-0.5">
              <Text class="line-clamp-1 text-[11px] text-muted-foreground">
                {t("traffic.summaryUpload")}
              </Text>
              <Text class="line-clamp-1 text-sm font-bold text-success tabular-nums">
                {formatBytes(ctrl.report().totalUpload)}
              </Text>
            </View>
          </View>
        </View>

        <List<TrafficRankItem>
          each={ctrl.report().items}
          keyExtractor={(item) => item.name}
          estimatedItemSize={76}
          keyboardDismissMode="on-drag"
          refreshing={ctrl.refreshing()}
          onRefresh={() => void ctrl.fetchStats(true)}
          class="flex-1 min-h-0"
          contentClass="px-4 pt-3 gap-2.5"
          contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
          scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
          empty={
            <View class="pt-4">
              <EmptyState
                icon="barChart"
                title={t("traffic.emptyTitle")}
                description={
                  supportsProcessRouting
                    ? t("traffic.emptyDesc")
                    : t("traffic.emptyDescHostOnly")
                }
              />
            </View>
          }
        >
          {(item, idx) => (
            <Button
              selected={ctrl.selectedName() === item().name}
              onPress={() => {
                triggerSelectionHaptic();
                ctrl.selectedName.set(item().name);
              }}
              class={`rounded-(--radius-card) border p-3.5 gap-1.5 active:bg-accent transition-colors duration-150 ${
                ctrl.selectedName() === item().name
                  ? "border-primary bg-primary/8"
                  : "border-border bg-card"
              }`}
            >
              <View class="flex-row items-center justify-between gap-2">
                <View class="flex-1 min-w-0 flex-row items-center gap-2">
                  <Text class="text-xs font-semibold text-muted-foreground tabular-nums">
                    #{idx() + 1}
                  </Text>
                  <Text class="flex-1 min-w-0 line-clamp-1 text-[14px] font-semibold text-foreground">
                    {item().name}
                  </Text>
                </View>
                <Text class="text-[13px] font-bold text-foreground tabular-nums">
                  {formatBytes(item().total)}
                </Text>
              </View>

              <View class="flex-row items-center justify-between gap-2">
                <Text class="text-xs text-muted-foreground tabular-nums">
                  ↓ {formatBytes(item().download)} · ↑ {formatBytes(item().upload)} ·{" "}
                  {t("traffic.summaryConnections", { count: item().connections })}
                </Text>
                <Text class="text-xs font-medium text-primary tabular-nums">
                  {item().sharePct.toFixed(1)}%
                </Text>
              </View>

              <View class="h-1 w-full rounded-full bg-muted overflow-hidden">
                <View
                  class="h-full rounded-full bg-primary"
                  style={{
                    width: `${Math.min(100, Math.max(2, Math.round(item().sharePct)))}%`,
                  }}
                />
              </View>
            </Button>
          )}
        </List>

        <BottomSheet
          open={ctrl.selectedItem() !== null}
          onClose={() => ctrl.selectedName.set(null)}
          accessibilityLabel={ctrl.selectedItem()?.name ?? t("nav.traffic")}
        >
          <If when={ctrl.selectedItem()}>
            {(item) => (
              <View class="gap-3">
                <View class="flex-row items-center justify-between gap-2">
                  <Text class="flex-1 min-w-0 line-clamp-1 text-[15px] font-semibold text-foreground">
                    {item().name}
                  </Text>
                  <StatusPill label={`${item().sharePct.toFixed(1)}%`} tone="primary" />
                </View>

                <Card class="p-3">
                  <DetailRow label={t("traffic.colTotal")} value={formatBytes(item().total)} />
                  <DetailRow
                    label={t("traffic.colDownload")}
                    value={formatBytes(item().download)}
                  />
                  <DetailRow
                    label={t("traffic.colUpload")}
                    value={formatBytes(item().upload)}
                  />
                  <DetailRow
                    label={t("traffic.colConnections")}
                    value={String(item().connections)}
                  />
                </Card>

                <View class="gap-2">
                  <View class="flex-row items-center gap-2">
                    <View class="flex-1">
                      <ActionButton
                        fullWidth
                        label={t("customRules.addRuleFromTraffic")}
                        icon="plus"
                        variant="primary"
                        size="sm"
                        onPress={() => {
                          const name = item().name;
                          ctrl.selectedName.set(null);
                          openQuickRuleModal({
                            ruleType: ctrl.isHostMode()
                              ? "DOMAIN-SUFFIX"
                              : "PROCESS-NAME",
                            payload: name,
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
                          void Clipboard.writeText(item().name);
                          showToast(t("contextMenu.copied", { value: item().name }), "info");
                        }}
                      />
                    </View>
                  </View>
                  <View class="flex-row items-center gap-2">
                    <View class="flex-1">
                      <ActionButton
                        fullWidth
                        label={t("traffic.copyRuleDirect")}
                        size="sm"
                        onPress={() => void ctrl.copyRuleSnippet("DIRECT")}
                      />
                    </View>
                    <View class="flex-1">
                      <ActionButton
                        fullWidth
                        label={t("traffic.copyRuleReject")}
                        variant="danger"
                        size="sm"
                        onPress={() => void ctrl.copyRuleSnippet("REJECT")}
                      />
                    </View>
                  </View>
                </View>
              </View>
            )}
          </If>
        </BottomSheet>
      </View>
    </NavPage>
  );
}
