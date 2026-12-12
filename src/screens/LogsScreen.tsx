import { computed, effect, Scroll, platform, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { api, formatBytes } from "../api/native";
import { showToast, telemetry } from "../store/appStore";
import type { LogStorageStats } from "../types";
import {
  ActionButton,
  Card,
  EmptyState,
  SelectField,
  TextField,
} from "../ui";

type LogFilter = "all" | "info" | "warning" | "error";

function formatEpochClock(ts: number): string {
  if (!ts) return "--:--:--";
  const d = new Date(ts * 1000);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function LogsScreen() {
  const query = signal("");
  const logLevel = signal<LogFilter>("all");
  const logStats = signal<LogStorageStats | null>(null);

  const refreshLogStats = async () => {
    try {
      logStats.set(await api.logStats());
    } catch {
      // ignore
    }
  };

  effect(() => {
    telemetry().logs.length;
    void refreshLogStats();
  });

  const filteredLogs = computed(() => {
    const q = query().trim().toLowerCase();
    const lvl = logLevel();
    return telemetry()
      .logs.filter((entry) => {
        if (lvl !== "all" && entry.level.toLowerCase() !== lvl) return false;
        if (q && !entry.payload.toLowerCase().includes(q)) return false;
        return true;
      })
      .reverse();
  });

  const handleClearLogs = async () => {
    await api.clearLogs();
    await refreshLogStats();
    showToast(t("toast.logsCleared"), "info");
  };

  const levelTone = (lvl: string) => {
    switch (lvl.toLowerCase()) {
      case "error":
        return "text-destructive";
      case "warning":
        return "text-warning";
      case "debug":
        return "text-muted-foreground";
      default:
        return "text-primary";
    }
  };

  return (
    <View class="flex-1 min-h-0 border-t border-border">
      <View class={`min-h-12 py-2 flex-row items-center justify-between flex-wrap gap-2.5 border-b border-border ${platform.desktop ? "px-6" : "px-4"}`}>
        <SelectField<LogFilter>
          compact
          options={[
            { value: "all", label: t("logs.levelAll") },
            { value: "info", label: t("logs.levelInfo") },
            { value: "warning", label: t("logs.levelWarn") },
            { value: "error", label: t("logs.levelError") },
          ]}
          value={logLevel}
          onChange={(v) => logLevel.set(v)}
          widthClass="w-32"
        />

        <View class="flex-row items-center gap-2 flex-1 justify-end">
          <TextField
            search
            value={query()}
            onChange={(v) => query.set(v)}
            placeholder={t("logs.searchPlaceholder")}
            class="flex-1 min-w-[140px] max-w-[240px]"
          />
          <ActionButton
            label={t("logs.clearLogs")}
            size="sm"
            onPress={() => void handleClearLogs()}
          />
        </View>
      </View>

      <Scroll
        class="flex-1"
        contentClass={`${platform.desktop ? "px-6" : "px-4"} py-4 pb-10`}
      >
        <If
          when={filteredLogs().length > 0}
          else={
            <EmptyState
              icon="terminal"
              title={t("logs.emptyTitle")}
              description={t("logs.emptyDesc")}
            />
          }
        >
          <Card class="p-3 bg-code-bg gap-1">
            <Each of={filteredLogs()} key={(l) => l.id}>
              {(entry) => (
                <View class="flex-row items-start gap-2.5 py-1.5 border-b border-border">
                  <Text
                    class="text-[11px] text-muted-foreground tabular-nums w-16"
                    style={{ fontFamily: "Menlo" }}
                  >
                    {formatEpochClock(entry().ts)}
                  </Text>
                  <Text
                    class={`text-[11px] font-bold uppercase w-14 ${levelTone(entry().level)}`}
                    style={{ fontFamily: "Menlo" }}
                  >
                    {entry().level}
                  </Text>
                  <Text
                    class="flex-1 text-xs text-code-foreground"
                    style={{ fontFamily: "Menlo" }}
                  >
                    {entry().payload}
                  </Text>
                </View>
              )}
            </Each>
          </Card>
        </If>
      </Scroll>

      {/* Bottom Status Strip showing exact Memory & Disk Rotation Limits */}
      <If when={logStats()}>
        {(st) => (
          <View
            class={`h-[58px] ${platform.desktop ? "px-6" : "px-4"} justify-center border-t border-border bg-card/45`}
          >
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