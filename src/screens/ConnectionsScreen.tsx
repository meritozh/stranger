import { computed, Scroll, signal, Text, View } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { api, formatBytes } from "../api/native";
import {
  ActionButton,
  Card,
  EmptyState,
  SectionHeader,
  SegmentedControl,
  StatusPill,
} from "../components/ui";
import {
  connections,
  connectionsTotals,
  refreshConnections,
  showToast,
  telemetry,
} from "../store/appStore";
import type { ConnectionItem } from "../types";

type SubView = "connections" | "logs";
type LogFilter = "all" | "info" | "warning" | "error";

export function ConnectionsScreen() {
  const subView = signal<SubView>("connections");
  const query = signal("");
  const logLevel = signal<LogFilter>("all");
  const selectedConn = signal<ConnectionItem | null>(null);

  const filteredConnections = computed(() => {
    const q = query().trim().toLowerCase();
    const list = connections();
    const filtered = q
      ? list.filter((c) => {
          const hay = [
            c.metadata.host,
            c.metadata.destinationIP,
            c.metadata.process,
            c.rule,
            c.rulePayload,
            ...c.chains,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return hay.includes(q);
        })
      : list;
    return filtered.slice(0, 120);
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
      .slice(-150)
      .reverse();
  });

  const handleCloseAll = async () => {
    try {
      await api.closeAllConnections();
      await refreshConnections();
      showToast("已断开全部活跃连接", "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleCloseOne = async (id: string) => {
    try {
      await api.closeConnection(id);
      selectedConn.set(null);
      await refreshConnections();
      showToast("已断开该连接", "info");
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const handleClearLogs = async () => {
    await api.clearLogs();
    showToast("日志已清空", "info");
  };

  const levelTone = (lvl: string) => {
    switch (lvl.toLowerCase()) {
      case "error":
        return "text-rose-500";
      case "warning":
        return "text-amber-500";
      case "debug":
        return "text-slate-400";
      default:
        return "text-stash-500";
    }
  };

  return (
    <View class="flex-1">
      <Scroll class="flex-1" contentClass="p-4 md:p-6 gap-4 pb-10">
        <Card class="p-3.5 gap-3">
          <SegmentedControl<SubView>
            options={[
              { value: "connections", label: `活跃连接 (${connections().length})` },
              { value: "logs", label: `内核日志 (${telemetry().logs.length})` },
            ]}
            value={subView}
            onChange={(v) => subView.set(v)}
          />

          <View class="flex-row items-center gap-2 flex-wrap">
            <Input
              value={query()}
              onChange={({ value }) => query.set(value)}
              placeholder={
                subView() === "connections"
                  ? "按域名、进程、规则或出站链过滤…"
                  : "按关键词搜索日志…"
              }
              class="flex-1 min-w-[180px] rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
            <If
              when={subView() === "connections"}
              else={<ActionButton label="清空日志" size="sm" onPress={() => handleClearLogs()} />}
            >
              <ActionButton label="刷新" size="sm" onPress={() => refreshConnections()} />
              <ActionButton
                label="断开全部"
                variant="danger"
                size="sm"
                onPress={() => handleCloseAll()}
              />
            </If>
          </View>

          <If when={subView() === "connections"}>
            <View class="flex-row items-center justify-between">
              <Text class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                展示 {filteredConnections().length} / {connections().length} 条活跃连接
              </Text>
              <Text class="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                ↓ {formatBytes(connectionsTotals().down)}  ↑ {formatBytes(connectionsTotals().up)}
              </Text>
            </View>
          </If>

          <If when={subView() === "logs"}>
            <SegmentedControl<LogFilter>
              options={[
                { value: "all", label: "全部" },
                { value: "info", label: "Info" },
                { value: "warning", label: "Warning" },
                { value: "error", label: "Error" },
              ]}
              value={logLevel}
              onChange={(v) => logLevel.set(v)}
            />
          </If>
        </Card>

        {/* Active Connections List */}
        <If when={subView() === "connections"}>
          <If
            when={filteredConnections().length > 0}
            else={
              <EmptyState
                title="暂无活跃连接"
                description="启动代理并产生网络流量后，这里会实时展示每个请求的域名、分流规则、出站代理链与上下行流量。"
              />
            }
          >
            <View class="gap-2">
              <Each of={filteredConnections()} key={(c) => c.id}>
                {(conn) => {
                  const target = () =>
                    conn().metadata.host ||
                    `${conn().metadata.destinationIP}:${conn().metadata.destinationPort}`;
                  const chain = () => [...conn().chains].reverse().join(" → ");
                  return (
                    <Button
                      onPress={() => selectedConn.set(conn())}
                      class="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 gap-1.5 active:opacity-80"
                    >
                      <View class="flex-row items-center justify-between gap-2">
                        <Text
                          class="flex-1 line-clamp-1 text-sm font-bold text-slate-900 dark:text-slate-50"
                        >
                          {target()}
                        </Text>
                        <Text class="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          ↓ {formatBytes(conn().download)} · ↑ {formatBytes(conn().upload)}
                        </Text>
                      </View>
                      <View class="flex-row items-center justify-between gap-2 flex-wrap">
                        <View class="flex-row items-center gap-1.5 flex-wrap">
                          <StatusPill
                            label={conn().metadata.network.toUpperCase()}
                            tone="slate"
                          />
                          <StatusPill
                            label={`${conn().rule}${conn().rulePayload ? `:${conn().rulePayload}` : ""}`}
                            tone="amber"
                          />
                          <StatusPill label={chain() || "DIRECT"} tone="blue" />
                        </View>
                        <If when={conn().metadata.process}>
                          <Text class="text-[11px] text-slate-400">
                            {conn().metadata.process}
                          </Text>
                        </If>
                      </View>
                    </Button>
                  );
                }}
              </Each>
            </View>
          </If>
        </If>

        {/* Realtime Logs Stream */}
        <If when={subView() === "logs"}>
          <If
            when={filteredLogs().length > 0}
            else={
              <EmptyState
                title="暂无内核日志"
                description="mihomo 核心运行后，系统会自动实时采集并展示内核运行日志。"
              />
            }
          >
            <Card class="p-3 bg-slate-950 border-slate-800 gap-1.5">
              <Each of={filteredLogs()} key={(l) => l.id}>
                {(entry) => (
                  <View class="flex-row items-start gap-2 py-1 border-b border-slate-900">
                    <Text
                      class={`text-[11px] font-bold uppercase w-14 ${levelTone(entry().level)}`}
                      style={{ fontFamily: "Menlo" }}
                    >
                      {entry().level}
                    </Text>
                    <Text
                      class="flex-1 text-xs text-slate-200"
                      style={{ fontFamily: "Menlo" }}
                    >
                      {entry().payload}
                    </Text>
                  </View>
                )}
              </Each>
            </Card>
          </If>
        </If>
      </Scroll>

      {/* Connection Inspector Modal */}
      <Dialog
        open={selectedConn() !== null}
        onOpenChange={({ open }) => {
          if (!open) selectedConn.set(null);
        }}
        backdropClass="bg-black/45 items-center justify-center p-4"
        class="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 gap-3"
      >
        <If when={selectedConn()}>
          {(c) => (
            <View class="gap-3">
              <SectionHeader
                title={c().metadata.host || c().metadata.destinationIP}
                subtitle={`连接 ID: ${c().id}`}
              />
              <View class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 gap-2">
                <DetailRow label="协议 / 类型" value={`${c().metadata.network.toUpperCase()} · ${c().metadata.type}`} />
                <DetailRow
                  label="源地址"
                  value={`${c().metadata.sourceIP}:${c().metadata.sourcePort}`}
                />
                <DetailRow
                  label="目标地址"
                  value={`${c().metadata.destinationIP}:${c().metadata.destinationPort}`}
                />
                <DetailRow
                  label="命中规则"
                  value={`${c().rule}${c().rulePayload ? ` (${c().rulePayload})` : ""}`}
                />
                <DetailRow
                  label="代理链"
                  value={[...c().chains].reverse().join(" → ")}
                />
                <DetailRow
                  label="进程"
                  value={c().metadata.process || "-"}
                />
                <DetailRow
                  label="流量统计"
                  value={`下行 ${formatBytes(c().download)} / 上行 ${formatBytes(c().upload)}`}
                />
              </View>
              <View class="flex-row justify-end gap-2">
                <ActionButton label="关闭" onPress={() => selectedConn.set(null)} />
                <ActionButton
                  label="断开此连接"
                  variant="danger"
                  onPress={() => handleCloseOne(c().id)}
                />
              </View>
            </View>
          )}
        </If>
      </Dialog>
    </View>
  );
}

function DetailRow(props: { label: string; value: string }) {
  return (
    <View class="flex-row items-center justify-between gap-3">
      <Text class="text-xs text-slate-500 dark:text-slate-400">{props.label}</Text>
      <Text class="flex-1 text-right text-xs font-semibold text-slate-900 dark:text-slate-100">
        {props.value}
      </Text>
    </View>
  );
}