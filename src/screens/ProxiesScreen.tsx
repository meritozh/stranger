import { computed, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import {
  api,
  extractProxyGroups,
  getLatestDelay,
  latencyTone,
} from "../api/native";
import {
  busyAction,
  coreStatus,
  delayOverrides,
  proxiesMap,
  proxiesSource,
  proxyProviders,
  refreshProxies,
  selectProxyNode,
  showToast,
  testGroupNodesDelay,
  testSingleNodeDelay,
  toggleCoreRunning,
} from "../store/appStore";
import {
  ActionButton,
  animateLayout,
  Card,
  EmptyState,
  Icon,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
} from "../ui";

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
    animateLayout("ease");
    collapsed.update((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const filteredNodes = (all: string[]) => {
    const q = search().trim().toLowerCase();
    const list = q ? all.filter((n) => n.toLowerCase().includes(q)) : [...all];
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
      showToast(t("toast.providerUpdated", { name }), "success");
    } catch (err) {
      showToast(t("toast.updateFailed", { err: String(err) }), "error");
    } finally {
      updatingProvider.set(null);
    }
  };

  const delayBadgeColor = (ms: number | null) => {
    switch (latencyTone(ms)) {
      case "fast":
        return "text-success";
      case "medium":
        return "text-warning";
      case "slow":
      case "timeout":
        return "text-destructive";
      default:
        return "text-muted-foreground";
    }
  };

  return (
    <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
      <Card class="p-3.5 gap-3">
        <View class="flex-row items-center gap-2 flex-wrap">
          <TextField
            search
            value={search()}
            onChange={(v) => search.set(v)}
            placeholder={t("proxies.searchPlaceholder")}
            class="flex-1 min-w-[200px]"
          />
          <StatusPill
            label={proxiesSource() === "live" ? t("proxies.sourceLive") : t("proxies.sourceConfig")}
            tone={proxiesSource() === "live" ? "success" : "primary"}
          />
          <ActionButton
            label={t("common.refresh")}
            icon="refresh"
            size="sm"
            onPress={() => void refreshProxies()}
          />
        </View>
        <View class="flex-row items-center justify-between gap-3 flex-wrap">
          <View class="w-56">
            <SegmentedControl<SortBy>
              compact
              options={[
                { value: "default", label: t("proxies.sortDefault") },
                { value: "latency", label: t("proxies.sortLatency") },
                { value: "name", label: t("proxies.sortName") },
              ]}
              value={sortBy}
              onChange={(v) => sortBy.set(v)}
            />
          </View>
          <View class="w-32">
            <SegmentedControl<ViewStyle>
              compact
              options={[
                { value: "grid", label: t("proxies.viewGrid") },
                { value: "list", label: t("proxies.viewList") },
              ]}
              value={viewStyle}
              onChange={(v) => {
                animateLayout("ease");
                viewStyle.set(v);
              }}
            />
          </View>
        </View>
      </Card>

      <If when={providerList().length > 0}>
        <Card>
          <SectionHeader title={t("proxies.providersTitle")} />
          <View class="gap-2">
            <Each of={providerList()} key={(p) => p.name}>
              {(p) => (
                <View class="flex-row items-center justify-between rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5">
                  <View class="gap-0.5">
                    <Text class="text-[13px] font-semibold text-foreground">{p().name}</Text>
                    <Text class="text-xs text-muted-foreground">
                      {t("proxies.providerMeta", {
                        count: p().proxies?.length ?? 0,
                        vehicle: p().vehicleType ?? "HTTP",
                      })}
                    </Text>
                  </View>
                  <ActionButton
                    label={t("common.update")}
                    icon="refresh"
                    size="sm"
                    busy={updatingProvider() === p().name}
                    onPress={() => void handleUpdateProvider(p().name)}
                  />
                </View>
              )}
            </Each>
          </View>
        </Card>
      </If>

      <If
        when={groups().length > 0}
        else={
          <EmptyState
            icon="network"
            title={
              coreStatus().running
                ? t("proxies.emptyRunningTitle")
                : t("proxies.emptyStoppedTitle")
            }
            description={
              coreStatus().running
                ? t("proxies.emptyRunningDesc")
                : t("proxies.emptyStoppedDesc")
            }
            actionLabel={coreStatus().running ? t("proxies.reload") : t("proxies.startNow")}
            onAction={() => (coreStatus().running ? void refreshProxies() : void toggleCoreRunning())}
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
                  <View class="flex-row items-center justify-between gap-2">
                    <Button
                      onPress={() => toggleCollapse(group().name)}
                      class="flex-1 flex-row items-center gap-2.5 py-0.5"
                    >
                      <Icon
                        name={isCollapsed() ? "chevronRight" : "chevronDown"}
                        size={14}
                        tone="muted"
                      />
                      <View class="flex-1 gap-0.5">
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Text class="text-[14px] font-semibold text-foreground">
                            {group().name}
                          </Text>
                          <StatusPill label={group().type} tone="neutral" />
                          <If when={group().now}>
                            <StatusPill label={group().now} tone="primary" />
                          </If>
                        </View>
                        <Text class="text-xs text-muted-foreground">
                          {t("proxies.nodeCount", { count: nodes().length })}
                        </Text>
                      </View>
                    </Button>
                    <ActionButton
                      label={t("proxies.testSpeed")}
                      icon="bolt"
                      size="sm"
                      disabled={proxiesSource() !== "live"}
                      busy={testing()}
                      onPress={() => void testGroupNodesDelay(group().name)}
                    />
                  </View>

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
                              onPress={() => {
                                if (group().selectable) {
                                  void selectProxyNode(group().name, nodeName());
                                } else {
                                  void testSingleNodeDelay(nodeName());
                                }
                              }}
                              class={`${
                                viewStyle() === "grid"
                                  ? "w-[48%] md:w-[31.8%] lg:w-[23.8%]"
                                  : "w-full"
                              } rounded-(--radius) border p-3 gap-1.5 transition-colors duration-150 active:scale-(--press-scale) focus-visible:ring-2 focus-visible:ring-ring ${
                                selected()
                                  ? "border-primary bg-primary/10"
                                  : "border-border bg-surface-elevated hover:bg-accent"
                              }`}
                            >
                              <View class="flex-row items-center justify-between gap-2">
                                <Text
                                  class={`flex-1 line-clamp-1 text-xs font-semibold ${
                                    selected() ? "text-primary" : "text-foreground"
                                  }`}
                                >
                                  {nodeName()}
                                </Text>
                                <If when={selected()}>
                                  <View class="size-2 rounded-full bg-primary" />
                                </If>
                              </View>
                              <View class="flex-row items-center justify-between gap-2">
                                <Text class="flex-1 line-clamp-1 text-[11px] text-muted-foreground">
                                  {raw()?.type ?? "Proxy"}
                                  {raw()?.server ? ` · ${raw()?.server}` : ""}
                                </Text>
                                <If when={proxiesSource() === "live"}>
                                  <Button
                                    onPress={() => void testSingleNodeDelay(nodeName())}
                                    class="px-1.5 py-0.5 rounded bg-muted hover:bg-accent"
                                  >
                                  <Text
                                    class={`text-[11px] font-semibold tabular-nums ${delayBadgeColor(delay())}`}
                                  >
                                    {delay() == null
                                      ? t("proxies.testSpeed")
                                      : delay()! <= 0
                                        ? t("status.timeout")
                                        : `${delay()} ms`}
                                  </Text>
                                </Button>
                                </If>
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