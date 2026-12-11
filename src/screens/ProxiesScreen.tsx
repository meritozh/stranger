import { computed, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import {
  api,
  extractProxyGroups,
  getLatestDelay,
  latencyTone,
} from "../api/native";
import {
  ActionButton,
  Card,
  EmptyState,
  GLASS_INTERACTIVE_STYLE,
  INPUT_WELL_CLASS,
  SectionHeader,
  SegmentedControl,
  StatusPill,
} from "../components/ui";
import {
  busyAction,
  coreStatus,
  delayOverrides,
  proxiesMap,
  proxyProviders,
  refreshProxies,
  selectProxyNode,
  showToast,
  testGroupNodesDelay,
  testSingleNodeDelay,
  toggleCoreRunning,
} from "../store/appStore";

type SortBy = "default" | "latency" | "name";
type ViewStyle = "grid" | "list";

export function ProxiesScreen() {
  const search = signal("");
  const sortBy = signal<SortBy>("default");
  const viewStyle = signal<ViewStyle>("grid");
  const collapsed = signal<Record<string, boolean>>({});
  const updatingProvider = signal<string | null>(null);

  const groups = computed(() => extractProxyGroups(proxiesMap(), coreStatus().mode));
  const providerList = computed(() => Object.values(proxyProviders()));

  const getDelay = (name: string): number | null => {
    const ov = delayOverrides()[name];
    if (typeof ov === "number") return ov;
    return getLatestDelay(proxiesMap()[name]);
  };

  const toggleCollapse = (name: string) => {
    collapsed.update((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const filteredNodes = (all: string[]) => {
    const q = search().trim().toLowerCase();
    let list = q ? all.filter((n) => n.toLowerCase().includes(q)) : [...all];
    const mode = sortBy();
    if (mode === "name") {
      list.sort((a, b) => a.localeCompare(b));
    } else if (mode === "latency") {
      list.sort((a, b) => {
        const da = getDelay(a);
        const db = getDelay(b);
        const va = da && da > 0 ? da : 999999;
        const vb = db && db > 0 ? db : 999999;
        return va - vb;
      });
    }
    return list;
  };

  const handleUpdateProvider = async (name: string) => {
    updatingProvider.set(name);
    try {
      await api.updateProxyProvider(name);
      await refreshProxies();
      showToast(`已更新代理集合：${name}`, "success");
    } catch (err) {
      showToast(`更新失败: ${String(err)}`, "error");
    } finally {
      updatingProvider.set(null);
    }
  };

  const delayBadgeColor = (ms: number | null) => {
    switch (latencyTone(ms)) {
      case "fast":
        return "text-emerald-600 dark:text-emerald-400";
      case "medium":
        return "text-amber-600 dark:text-amber-400";
      case "slow":
        return "text-rose-600 dark:text-rose-400";
      case "timeout":
        return "text-rose-500";
      default:
        return "text-slate-400";
    }
  };

  return (
    <Scroll class="flex-1" contentClass="p-4 md:p-6 gap-4 pb-10">
      {/* Toolbar */}
      <Card class="p-3.5 gap-3">
        <View class="flex-row items-center gap-2 flex-wrap">
          <Input
            value={search()}
            onChange={({ value }) => search.set(value)}
            placeholder="搜索节点或策略组名称…"
            class={`flex-1 min-w-[180px] ${INPUT_WELL_CLASS}`}
          />
          <ActionButton label="刷新" size="sm" onPress={() => refreshProxies()} />
        </View>
        <View class="flex-row items-center justify-between gap-3 flex-wrap">
          <View class="w-56">
            <SegmentedControl<SortBy>
              options={[
                { value: "default", label: "默认" },
                { value: "latency", label: "按延迟" },
                { value: "name", label: "按名称" },
              ]}
              value={sortBy}
              onChange={(v) => sortBy.set(v)}
            />
          </View>
          <View class="w-32">
            <SegmentedControl<ViewStyle>
              options={[
                { value: "grid", label: "网格" },
                { value: "list", label: "列表" },
              ]}
              value={viewStyle}
              onChange={(v) => viewStyle.set(v)}
            />
          </View>
        </View>
      </Card>

      {/* Proxy Providers if present */}
      <If when={providerList().length > 0}>
        <Card>
          <SectionHeader title="远程代理集合 (Proxy Providers)" />
          <View class="gap-2">
            <Each of={providerList()} key={(p) => p.name}>
              {(p) => (
                <View class="flex-row items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3 py-2.5">
                  <View class="gap-0.5">
                    <Text class="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {p().name}
                    </Text>
                    <Text class="text-xs text-slate-500 dark:text-slate-400">
                      {p().proxies?.length ?? 0} 个节点 · {p().vehicleType ?? "HTTP"}
                    </Text>
                  </View>
                  <ActionButton
                    label="更新"
                    size="sm"
                    busy={updatingProvider() === p().name}
                    onPress={() => handleUpdateProvider(p().name)}
                  />
                </View>
              )}
            </Each>
          </View>
        </Card>
      </If>

      {/* Policy Groups */}
      <If
        when={groups().length > 0}
        else={
          <EmptyState
            title={coreStatus().running ? "暂无策略组" : "代理核心未运行"}
            description={
              coreStatus().running
                ? "当前配置文件未包含策略组，请导入机场订阅或在配置页编辑。"
                : "请先启动代理核心以加载策略组并进行延迟测速。"
            }
            actionLabel={coreStatus().running ? "重新加载" : "立即启动"}
            onAction={() => (coreStatus().running ? refreshProxies() : toggleCoreRunning())}
          />
        }
      >
        <View class="gap-4">
          <Each of={groups()} key={(g) => g.name}>
            {(group) => {
              const isCollapsed = () => Boolean(collapsed()[group().name]);
              const nodes = () => filteredNodes(group().all);
              const testing = () => busyAction() === `delay:${group().name}`;

              return (
                <Card class="p-4 gap-3">
                  {/* Group Header */}
                  <View class="flex-row items-center justify-between gap-2">
                    <Button
                      onPress={() => toggleCollapse(group().name)}
                      class="flex-1 flex-row items-center gap-2.5"
                    >
                      <Text class="text-xs text-slate-400">
                        {isCollapsed() ? "▸" : "▾"}
                      </Text>
                      <View class="flex-1 gap-0.5">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-base font-bold text-slate-900 dark:text-slate-50">
                            {group().name}
                          </Text>
                          <StatusPill label={group().type} tone="slate" />
                          <If when={group().now}>
                            <StatusPill label={group().now} tone="blue" />
                          </If>
                        </View>
                        <Text class="text-xs text-slate-500 dark:text-slate-400">
                          {nodes().length} 个节点
                        </Text>
                      </View>
                    </Button>
                    <ActionButton
                      label="测速"
                      size="sm"
                      busy={testing()}
                      onPress={() => testGroupNodesDelay(group().name)}
                    />
                  </View>

                  {/* Node Grid / List */}
                  <If when={!isCollapsed()}>
                    <View
                      class={
                        viewStyle() === "grid"
                          ? "flex-row flex-wrap gap-2.5"
                          : "gap-2"
                      }
                    >
                      <Each of={nodes()} key={(n) => n}>
                        {(nodeName) => {
                          const selected = () => group().now === nodeName();
                          const raw = () => proxiesMap()[nodeName()];
                          const delay = () => getDelay(nodeName());

                          return (
                            <Button
                              selected={selected()}
                              style={selected() ? GLASS_INTERACTIVE_STYLE : undefined}
                              onPress={() => {
                                if (group().selectable) {
                                  selectProxyNode(group().name, nodeName());
                                } else {
                                  testSingleNodeDelay(nodeName());
                                }
                              }}
                              class={`${
                                viewStyle() === "grid"
                                  ? "w-[48%] md:w-[31.8%] lg:w-[23.8%]"
                                  : "w-full"
                              } rounded-[14px] border p-3 gap-1.5 active:opacity-80 ${
                                selected()
                                  ? "border-stash-500/60 bg-stash-500/12 dark:bg-stash-500/20"
                                  : "border-black/[0.06] dark:border-white/[0.08] bg-black/[0.025] dark:bg-white/[0.045] hover:bg-black/[0.045] dark:hover:bg-white/[0.07]"
                              }`}
                            >
                              <View class="flex-row items-center justify-between gap-2">
                                <Text
                                  class={`flex-1 line-clamp-1 text-xs font-bold ${
                                    selected()
                                      ? "text-stash-600 dark:text-stash-400"
                                      : "text-slate-800 dark:text-slate-100"
                                  }`}
                                >
                                  {nodeName()}
                                </Text>
                                <If when={selected()}>
                                  <View class="size-2 rounded-full bg-stash-500" />
                                </If>
                              </View>
                              <View class="flex-row items-center justify-between gap-2">
                                <Text class="text-[11px] text-slate-500 dark:text-slate-400">
                                  {raw()?.type ?? "Proxy"}
                                </Text>
                                <Button
                                  onPress={() => testSingleNodeDelay(nodeName())}
                                  class="px-1.5 py-0.5 rounded bg-slate-200/60 dark:bg-slate-700/60"
                                >
                                  <Text class={`text-[11px] font-semibold tabular-nums ${delayBadgeColor(delay())}`}>
                                    {delay() == null
                                      ? "测速"
                                      : delay()! <= 0
                                        ? "超时"
                                        : `${delay()} ms`}
                                  </Text>
                                </Button>
                              </View>
                            </Button>
                          );
                        }}
                      </Each>
                    </View>
                  </If>
                </Card>
              );
            }}
          </Each>
        </View>
      </If>
    </Scroll>
  );
}