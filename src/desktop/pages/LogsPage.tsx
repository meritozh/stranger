import { Scroll, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { formatBytes } from "../../api/native";
import {
  createLogsController,
  formatEpochClock,
  type LogFilter,
  logLevelToneClass,
} from "../../features/logs";
import { ActionButton, EmptyState, SelectField, TextField } from "../../ui";

export function LogsPage() {
  const ctrl = createLogsController();

  return (
    <View class="flex-1 min-h-0 border-t border-border">
      <View class="min-h-12 py-2 flex-row items-center justify-between flex-wrap gap-2.5 border-b border-border px-6">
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
          widthClass="w-32"
        />

        <View class="flex-row items-center gap-2 flex-1 justify-end">
          <TextField
            search
            value={ctrl.query()}
            onChange={(v) => ctrl.query.set(v)}
            placeholder={t("logs.searchPlaceholder")}
            class="flex-1 min-w-[140px] max-w-[240px]"
          />
          <ActionButton
            label={t("logs.clearLogs")}
            size="sm"
            onPress={() => void ctrl.handleClearLogs()}
          />
        </View>
      </View>

      <Scroll class="flex-1" contentClass="pb-10">
        <If
          when={ctrl.filteredLogs().length > 0}
          else={
            <View class="px-6 py-4">
              <EmptyState
                icon="terminal"
                title={t("logs.emptyTitle")}
                description={t("logs.emptyDesc")}
              />
            </View>
          }
        >
          <View>
            <Each of={ctrl.filteredLogs()} key={(l) => l.id}>
              {(entry) => (
                <View class="flex-row items-start gap-2.5 px-6 py-2 border-b border-border">
                  <Text
                    class="text-[11px] text-muted-foreground tabular-nums w-16"
                    style={{ fontFamily: "Menlo" }}
                  >
                    {formatEpochClock(entry().ts)}
                  </Text>
                  <Text
                    class={`text-[11px] font-bold uppercase w-14 ${logLevelToneClass(entry().level)}`}
                    style={{ fontFamily: "Menlo" }}
                  >
                    {entry().level}
                  </Text>
                  <Text
                    class="flex-1 min-w-0 text-xs text-foreground"
                    style={{ fontFamily: "Menlo" }}
                  >
                    {entry().payload}
                  </Text>
                </View>
              )}
            </Each>
          </View>
        </If>
      </Scroll>

      <If when={ctrl.logStats()}>
        {(st) => (
          <View class="h-[58px] px-6 justify-center border-t border-border bg-card/45">
            <Text class="text-xs text-muted-foreground tabular-nums">
              {t("logs.storageStatus", {
                count: st().memoryCount,
                max: st().maxEntries,
                disk: formatBytes(st().diskBytes),
                maxDisk: formatBytes(st().maxDiskBytes),
              })}
            </Text>
          </View>
        )}
      </If>
    </View>
  );
}
