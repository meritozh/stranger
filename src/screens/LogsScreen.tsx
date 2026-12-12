import { computed, Scroll, signal, Text, View } from "nsh";
import { api } from "../api/native";
import { showToast, telemetry } from "../store/appStore";
import {
  ActionButton,
  Card,
  EmptyState,
  SegmentedControl,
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

  const filteredLogs = computed(() => {
    const q = query().trim().toLowerCase();
    const lvl = logLevel();
    return telemetry()
      .logs.filter((entry) => {
        if (lvl !== "all" && entry.level.toLowerCase() !== lvl) return false;
        if (q && !entry.payload.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(-250)
      .reverse();
  });

  const handleClearLogs = async () => {
    await api.clearLogs();
    showToast("日志已清空", "info");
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
    <View class="flex-1 min-h-0">
      {/* Clean Single-Row Filter & Search Bar */}
      <View class="h-12 px-6 flex-row items-center justify-between gap-3 border-b border-border">
        <View class="w-72">
          <SegmentedControl<LogFilter>
            compact
            options={[
              { value: "all", label: "全部" },
              { value: "info", label: "Info" },
              { value: "warning", label: "Warn" },
              { value: "error", label: "Error" },
            ]}
            value={logLevel}
            onChange={(v) => logLevel.set(v)}
          />
        </View>

        <View class="flex-row items-center gap-2 flex-1 justify-end">
          <TextField
            search
            value={query()}
            onChange={(v) => query.set(v)}
            placeholder="按关键词搜索内核日志…"
            class="w-64"
          />
          <ActionButton
            label="清空日志"
            size="sm"
            onPress={() => void handleClearLogs()}
          />
        </View>
      </View>

      {/* Log Stream Body */}
      <Scroll class="flex-1" contentClass="px-6 py-4 pb-10">
        <If
          when={filteredLogs().length > 0}
          else={
            <EmptyState
              icon="terminal"
              title="暂无运行日志"
              description="启动 PacketTunnel 扩展后，mihomo 内核的实时运行日志、规则匹配与诊断记录将显示在这里。"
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
    </View>
  );
}