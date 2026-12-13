import { computed, effect, signal } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import { showToast, telemetry } from "../store/appStore";
import type { LogStorageStats } from "../types";

export type LogFilter = "all" | "info" | "warning" | "error";

export function formatEpochClock(ts: number): string {
  if (!ts) return "--:--:--";
  const d = new Date(ts * 1000);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function logLevelToneClass(lvl: string): string {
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
}

export function createLogsController() {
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

  // Track both count and newest entry ID so disk/memory stats stay live when ring buffer is full.
  effect(() => {
    const entries = telemetry().logs;
    entries.length;
    entries[entries.length - 1]?.id;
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
    try {
      await api.clearLogs();
      await refreshLogStats();
      showToast(t("toast.logsCleared"), "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return {
    query,
    logLevel,
    logStats,
    filteredLogs,
    refreshLogStats,
    handleClearLogs,
  };
}
