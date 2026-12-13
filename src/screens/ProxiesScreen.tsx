import { computed, platform, safeAreaInsets, Scroll, signal, Text, View } from "nsh";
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
  chunkPairs,
  EmptyState,
  Icon,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SectionHeader,
  SegmentedControl,
  SelectField,
  StatusPill,
  TextField,
  triggerSelectionHaptic,
} from "../ui";

type SortBy = "default" | "latency" | "name";
type ViewStyle = "grid" | "list";

export function ProxiesScreen() {
  const insets = safeAreaInsets();
  const search = signal("");
  const sortBy = signal<SortBy>("default");
  const viewStyle = signal<ViewStyle>("grid");
  const collapsed = signal<Record<string, boolean>>({});
  const updatingProvider = signal<string | null>(null);
  const refreshing = signal(false);

  const handleRefresh = async () => {
    refreshing.set(true);
    try {
      await refreshProxies();
    } finally {
      refreshing.set(false);
    }
  };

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

  const renderNodeCard = (groupName: string, selectable: boolean, nodeName: () => string, gridRow: boolean) => {
    const selected = () => groups().find((g) => g.name === groupName)?.now === nodeName();
    const raw = () => proxiesMap()[nodeName()];
    const delay = () => getDelay(nodeName());

    return (
      <Button
        selected={selected()}
        onPress={() => {
          triggerSelectionHaptic();
          if (selectable) {
            void selectProxyNode(groupName, nodeName());
          } else {
            void testSingleNodeDelay(nodeName());
          }
        }}
        class={`${
          gridRow
            ? platform.desktop
              ? "w-[48%] md:w-[31.8%] lg:w-[23.8%]"
              : "flex-1 min-w-0 min-h-[58px]"
            : platform.desktop
              ? "w-full"
              : "w-full min-h-[54px]"
        } rounded-(--radius) border p-3 gap-1.5 transition-colors duration-150 active:scale-(--press-scale) focus-visible:ring-2 focus-visible:ring-ring ${
          selected()
            ? "border-primary bg-primary/10"
            : "border-border bg-surface-elevated hover:bg-accent"
        }`}
      >
        <View class="flex-row items-center justify-between gap-2">
          <Text
            class={`flex-1 min-w-0 line-clamp-1 text-xs font-semibold ${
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
          <Text class="flex-1 min-w-0 line-clamp-1 text-[11px] text-muted-foreground">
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
  };

  return (
    <Scroll
      class="flex-1"
      keyboardDismissMode="on-drag"
      refreshing={!platform.desktop ? refreshing() : undefined}
      onRefresh={!platform.desktop ? () => void handleRefresh() : undefined}
      contentClass={`${platform.desktop ? "px-6 pb-10" : "px-4"} pt-2 gap-4`}
      contentStyle={
        platform.desktop ? undefined : { paddingBottom: mobileScrollBottomPadding(insets().bottom) }
      }
      scrollbarInset={
        platform.desktop ? undefined : { bottom: mobileScrollbarBottomInset(insets().bottom) }
      }
    >
      <Card class="p-3.5 gap-3">
        <If
          when={platform.desktop}
          else={
            <View class="gap-2.5">
              <TextField
                search
                returnKeyType="search"
                value={search()}
                onChange={(v) => search.set(v)}
                placeholder={t("proxies.searchPlaceholder")}
              />
              <View class="flex-row items-center gap-2">
                <SelectField<SortBy>
                  compact
                  options={[
                    { value: "default", label: t("proxies.sortDefault") },
                    { value: "latency", label: t("proxies.sortLatency") },
                    { value: "name", label: t("proxies.sortName") },
                  ]}
                  value={sortBy}
                  onChange={(v) => sortBy.set(v)}
                  class="flex-1 min-w-0"
                  widthClass="w-full"
                />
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
              <View class="flex-row items-center justify-between gap-2">
                <StatusPill
                  label={proxiesSource() === "live" ? t("proxies.sourceLive") : t("proxies.sourceConfig")}
                  tone={proxiesSource() === "live" ? "success" : "primary"}
                />
              </View>
            </View>
          }
        >
          <View class="gap-3">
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
              <SelectField<SortBy>
                compact
                options={[
                  { value: "default", label: t("proxies.sortDefault") },
                  { value: "latency", label: t("proxies.sortLatency") },
                  { value: "name", label: t("proxies.sortName") },
                ]}
                value={sortBy}
                onChange={(v) => sortBy.set(v)}
                widthClass="w-36"
              />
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
        </If>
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
                  <If
                    when={platform.desktop}
                    else={
                      <View class="gap-2">
                        <View class="flex-row items-center justify-between gap-2">
                          <Button
                            onPress={() => toggleCollapse(group().name)}
                            class="flex-1 min-w-0 min-h-[40px] flex-row items-center gap-2"
                          >
                            <Icon
                              name={isCollapsed() ? "chevronRight" : "chevronDown"}
                              size={15}
                              tone="muted"
                            />
                            <Text class="flex-1 min-w-0 line-clamp-1 text-[15px] font-semibold text-foreground">
                              {group().name}
                            </Text>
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
                        <View class="flex-row items-center gap-2 flex-wrap pl-6">
                          <StatusPill label={group().type} tone="neutral" />
                          <If when={group().now}>
                            <StatusPill label={group().now} tone="primary" />
                          </If>
                          <Text class="text-xs text-muted-foreground">
                            {t("proxies.nodeCount", { count: nodes().length })}
                          </Text>
                        </View>
                      </View>
                    }
                  >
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
                  </If>

                  <If when={!isCollapsed()}>
                    <If
                      when={!platform.desktop && viewStyle() === "grid"}
                      else={
                        <View
                          class={
                            viewStyle() === "grid"
                              ? "flex-row flex-wrap gap-2.5"
                              : "gap-2"
                          }
                        >
                          <Each of={nodes()} key={(n) => n}>
                            {(nodeName) =>
                              renderNodeCard(
                                group().name,
                                group().selectable,
                                nodeName,
                                viewStyle() === "grid",
                              )
                            }
                          </Each>
                        </View>
                      }
                    >
                      <View class="gap-2.5">
                        <Each of={chunkPairs(nodes())} key={(pair) => pair[0]}>
                          {(pair) => (
                            <View class="flex-row gap-2.5">
                              {renderNodeCard(
                                group().name,
                                group().selectable,
                                () => pair()[0],
                                true,
                              )}
                              <If when={pair()[1] !== null} else={<View class="flex-1" />}>
                                {renderNodeCard(
                                  group().name,
                                  group().selectable,
                                  () => pair()[1]!,
                                  true,
                                )}
                              </If>
                            </View>
                          )}
                        </Each>
                      </View>
                    </If>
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