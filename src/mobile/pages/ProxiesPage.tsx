import { safeAreaInsets, Scroll, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { ProxyNodeCard } from "../../components/ProxyNodeCard";
import { ProxyProvidersCard } from "../../components/ProxyProvidersCard";
import {
  createProxiesController,
  type ProxySortBy,
  type ProxyViewStyle,
} from "../../features/proxies";
import {
  busyAction,
  coreStatus,
  coreTransition,
  isCoreBusy,
  proxiesSource,
  refreshProxies,
  testGroupNodesDelay,
  toggleCoreRunning,
} from "../../store/appStore";
import {
  ActionButton,
  animateLayout,
  Card,
  chunkPairs,
  EmptyState,
  Icon,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SegmentedControl,
  SelectField,
  StatusPill,
  TextField,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

export function ProxiesPage() {
  const insets = safeAreaInsets();
  const ctrl = createProxiesController();

  return (
    <NavPage
      title={t("nav.proxies")}
      headerLargeTitle
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <Scroll
        class="flex-1 bg-background"
        keyboardDismissMode="on-drag"
        refreshing={ctrl.refreshing()}
        onRefresh={() => void ctrl.handleRefresh()}
        contentClass="px-4 pt-2 gap-4"
        contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
        scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
      >
        <Card class="p-3.5 gap-3">
          <View class="gap-2.5">
            <TextField
              search
              returnKeyType="search"
              value={ctrl.search()}
              onChange={(v) => ctrl.search.set(v)}
              placeholder={t("proxies.searchPlaceholder")}
            />
            <View class="flex-row items-center gap-2">
              <SelectField<ProxySortBy>
                compact
                options={[
                  { value: "default", label: t("proxies.sortDefault") },
                  { value: "latency", label: t("proxies.sortLatency") },
                  { value: "name", label: t("proxies.sortName") },
                ]}
                value={ctrl.sortBy}
                onChange={(v) => ctrl.sortBy.set(v)}
                class="flex-1 min-w-0"
                widthClass="w-full"
              />
              <SegmentedControl<ProxyViewStyle>
                compact
                options={[
                  { value: "grid", label: t("proxies.viewGrid") },
                  { value: "list", label: t("proxies.viewList") },
                ]}
                value={ctrl.viewStyle}
                onChange={(v) => {
                  animateLayout("ease");
                  ctrl.viewStyle.set(v);
                }}
              />
            </View>
            <View class="flex-row items-center justify-between gap-2">
              <StatusPill
                label={
                  proxiesSource() === "live"
                    ? t("proxies.sourceLive")
                    : t("proxies.sourceConfig")
                }
                tone={proxiesSource() === "live" ? "success" : "primary"}
              />
            </View>
          </View>
        </Card>

        <ProxyProvidersCard
          providers={ctrl.providerList}
          updatingName={ctrl.updatingProvider}
          onUpdateProvider={(name) => void ctrl.handleUpdateProvider(name)}
        />

        <If
          when={ctrl.groups().length > 0}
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
              actionLabel={
                coreTransition() === "starting"
                  ? t("status.starting")
                  : coreTransition() === "stopping"
                    ? t("status.stopping")
                    : coreStatus().running
                      ? t("proxies.reload")
                      : t("proxies.startNow")
              }
              actionDisabled={isCoreBusy()}
              actionBusy={isCoreBusy()}
              onAction={() =>
                coreStatus().running ? void refreshProxies() : void toggleCoreRunning()
              }
            />
          }
        >
          <View class="gap-4">
            <Each of={ctrl.groups()} key={(g) => g.name}>
              {(group) => {
                const isCollapsed = () => Boolean(ctrl.collapsed()[group().name]);
                const nodes = () => ctrl.filteredNodes(group().all);
                const testing = () => busyAction() === `delay:${group().name}`;

                return (
                  <Card class="p-4 gap-3">
                    <View class="gap-2">
                      <View class="flex-row items-center justify-between gap-2">
                        <Button
                          onPress={() => ctrl.toggleCollapse(group().name)}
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

                    <If when={!isCollapsed()}>
                      <If
                        when={ctrl.viewStyle() === "grid"}
                        else={
                          <View>
                            <Each of={nodes()} key={(n) => n}>
                              {(nodeName) => (
                                <ProxyNodeCard
                                  groupName={group().name}
                                  nodeName={nodeName}
                                  currentNow={() => group().now}
                                  selectable={group().selectable}
                                  getDelay={ctrl.getDelay}
                                  gridRow={false}
                                  layout="mobile"
                                />
                              )}
                            </Each>
                          </View>
                        }
                      >
                        <View class="gap-2.5">
                          <Each of={chunkPairs(nodes())} key={(pair) => pair[0]}>
                            {(pair) => (
                              <View class="flex-row gap-2.5">
                                <ProxyNodeCard
                                  groupName={group().name}
                                  nodeName={() => pair()[0]}
                                  currentNow={() => group().now}
                                  selectable={group().selectable}
                                  getDelay={ctrl.getDelay}
                                  gridRow
                                  layout="mobile"
                                />
                                <If when={pair()[1] !== null} else={<View class="flex-1" />}>
                                  <ProxyNodeCard
                                    groupName={group().name}
                                    nodeName={() => pair()[1]!}
                                    currentNow={() => group().now}
                                    selectable={group().selectable}
                                    getDelay={ctrl.getDelay}
                                    gridRow
                                    layout="mobile"
                                  />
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
    </NavPage>
  );
}
