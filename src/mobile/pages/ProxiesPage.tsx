import { safeAreaInsets, Scroll, signal, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { ProxyNodeCard } from "../../components/ProxyNodeCard";
import { SiteProbeModal } from "../../components/SiteProbeModal";
import { createProxiesController, type ProxySortBy } from "../../features/proxies";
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
  Card,
  EmptyState,
  Icon,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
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
  const showProbeModal = signal(false);

  return (
    <NavPage
      title={t("nav.desktopProxies")}
      headerLargeTitle
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <View class="flex-1 min-h-0 bg-background">
        <Scroll
          class="flex-1"
          keyboardDismissMode="on-drag"
          refreshing={ctrl.refreshing()}
          onRefresh={() => void ctrl.handleRefresh()}
          contentClass="px-4 pt-2 gap-4"
          contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
          scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
        >
          <Card class="p-3 gap-2.5">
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
              <ActionButton
                testID="proxies-probe-btn"
                label={t("proxies.probeBtn")}
                icon="globe"
                size="sm"
                onPress={() => showProbeModal.set(true)}
              />
            </View>
          </Card>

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
                      <View class="gap-1.5">
                        <View class="flex-row items-center justify-between gap-2">
                          <Button
                            onPress={() => ctrl.toggleCollapse(group().name)}
                            class="flex-1 min-w-0 min-h-[38px] flex-row items-center gap-2"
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
                          <If when={group().now}>
                            <StatusPill label={group().now} tone="primary" />
                          </If>
                          <Text class="text-xs text-muted-foreground tabular-nums">
                            {t("proxies.nodeCount", { count: nodes().length })}
                          </Text>
                        </View>
                      </View>

                      <If when={!isCollapsed()}>
                        <View class="grid grid-cols-2 auto-rows-fr gap-2.5">
                          <Each of={nodes()} key={(n) => n}>
                            {(nodeName) => (
                              <ProxyNodeCard
                                groupName={group().name}
                                nodeName={nodeName}
                                currentNow={() => group().now}
                                selectable={group().selectable}
                                getDelay={ctrl.getDelay}
                                gridRow
                                layout="mobile"
                              />
                            )}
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

        <SiteProbeModal
          open={showProbeModal}
          onClose={() => showProbeModal.set(false)}
          layout="mobile"
        />
      </View>
    </NavPage>
  );
}
