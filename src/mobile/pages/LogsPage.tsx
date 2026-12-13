import { List, safeAreaInsets, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { formatBytes } from "../../api/native";
import {
  createLogsController,
  formatEpochClock,
  type LogFilter,
  logLevelToneClass,
} from "../../features/logs";
import type { LogEntry } from "../../types";
import {
  ActionButton,
  EmptyState,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SelectField,
  TextField,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

export function LogsPage() {
  const insets = safeAreaInsets();
  const ctrl = createLogsController();

  return (
    <NavPage
      title={t("nav.logs")}
      headerLargeTitle={false}
      popOnSwipe
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
        <View class="px-4 py-2.5 gap-2 border-b border-border">
          <TextField
            search
            returnKeyType="search"
            value={ctrl.query()}
            onChange={(v) => ctrl.query.set(v)}
            placeholder={t("logs.searchPlaceholder")}
          />
          <View class="flex-row items-center gap-2">
            <SelectField<LogFilter>
              compact
              options={[
                { value: "all", label: t("logs.levelAll") },
                { value: "info", label: t("logs.levelInfo") },
                { value: "warning", label: t("logs.levelWarn") },
                { value: "error", label: t("logs.levelError") },
              ]}
              value={ctrl.logLevel}
              onChange={(v) => ctrl.logLevel.set(v)}
              class="flex-1 min-w-0"
              widthClass="w-full"
            />
            <ActionButton
              label={t("logs.clearLogs")}
              size="sm"
              onPress={() => void ctrl.handleClearLogs()}
            />
          </View>
          <If when={ctrl.logStats()}>
            {(st) => (
              <Text class="text-[11px] text-muted-foreground tabular-nums">
                {t("logs.storageStatus", {
                  count: st().memoryCount,
                  max: st().maxEntries,
                  disk: formatBytes(st().diskBytes),
                  maxDisk: formatBytes(st().maxDiskBytes),
                })}
              </Text>
            )}
          </If>
        </View>

        <List<LogEntry>
          each={ctrl.filteredLogs()}
          keyExtractor={(l) => String(l.id)}
          estimatedItemSize={56}
          keyboardDismissMode="on-drag"
          class="flex-1 min-h-0"
          contentClass="px-4 pt-3 gap-2"
          contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
          scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
          empty={
            <View class="pt-4">
              <EmptyState
                icon="terminal"
                title={t("logs.emptyTitle")}
                description={t("logs.emptyDesc")}
              />
            </View>
          }
        >
          {(entry) => (
            <View class="rounded-(--radius) border border-border bg-code-bg px-3 py-2.5 gap-1">
              <View class="flex-row items-center justify-between gap-2">
                <Text
                  class={`text-[11px] font-bold uppercase ${logLevelToneClass(entry().level)}`}
                  style={{ fontFamily: "Menlo" }}
                >
                  {entry().level}
                </Text>
                <Text
                  class="text-[11px] text-muted-foreground tabular-nums"
                  style={{ fontFamily: "Menlo" }}
                >
                  {formatEpochClock(entry().ts)}
                </Text>
              </View>
              <Text class="text-xs text-code-foreground" style={{ fontFamily: "Menlo" }}>
                {entry().payload}
              </Text>
            </View>
          )}
        </List>
      </View>
    </NavPage>
  );
}
