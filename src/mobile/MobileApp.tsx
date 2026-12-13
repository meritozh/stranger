import { safeAreaInsets, Text, View } from "nsh";
import { NavStack, Tab, Tabs } from "nsh/base";
import { t } from "nsh/i18n";
import {
  BackHandler,
  Icon as TabBarIcon,
  isAvailable as mobileAvailable,
  TabBar,
} from "nsh/mobile";
import { QuickRuleModal } from "../components/QuickRuleModal";
import { createProfilesController } from "../features/profiles";
import { useAppLifecycle } from "../store/appStore";
import { GLASS_REGULAR, Icon, ToastBanner, triggerSelectionHaptic } from "../ui";
import {
  activeMobileStack,
  connectionsStack,
  dashboardStack,
  isPushedYamlEditor,
  MOBILE_PRIMARY_TABS,
  moreStack,
  primaryTabIndex,
  profilesStack,
  proxiesStack,
  selectPrimaryTab,
  syncActiveTabFromMobile,
} from "./nav";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LogsPage } from "./pages/LogsPage";
import { MoreHubPage } from "./pages/MoreHubPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { ProxiesPage } from "./pages/ProxiesPage";
import { RulesPage } from "./pages/RulesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ToolboxPage } from "./pages/ToolboxPage";
import { TrafficPage } from "./pages/TrafficPage";
import { YamlEditorPage } from "./pages/YamlEditorPage";

export function MobileApp() {
  const insets = safeAreaInsets();
  useAppLifecycle();

  if (mobileAvailable) {
    BackHandler.on("press", () => {
      const stack = activeMobileStack();
      if (stack.routes().length > 1) {
        stack.pop();
        syncActiveTabFromMobile();
        return true;
      }
      return false;
    });
  }

  const profilesCtrl = createProfilesController({
    onOpenEditor: (target) => {
      profilesStack.push({ name: "yaml-editor", target });
      syncActiveTabFromMobile();
    },
    onCloseEditor: () => {
      if (profilesStack.routes().length > 1) {
        profilesStack.pop();
      }
      syncActiveTabFromMobile();
    },
  });

  const handlePrimaryTabSelect = (index: number) => {
    triggerSelectionHaptic();
    selectPrimaryTab(index);
  };

  return (
    <View class="flex-1 bg-background">
      <View class="flex-1 min-h-0">
        <If when={primaryTabIndex() === 0}>
          <NavStack state={dashboardStack} class="flex-1">
            {() => <DashboardPage />}
          </NavStack>
        </If>

        <If when={primaryTabIndex() === 1}>
          <NavStack state={proxiesStack} class="flex-1">
            {() => <ProxiesPage />}
          </NavStack>
        </If>

        <If when={primaryTabIndex() === 2}>
          <NavStack state={connectionsStack} class="flex-1">
            {() => <ConnectionsPage />}
          </NavStack>
        </If>

        <If when={primaryTabIndex() === 3}>
          <NavStack
            state={profilesStack}
            class="flex-1"
            onChange={() => syncActiveTabFromMobile()}
          >
            {(route) =>
              route.name === "profiles" ? (
                <ProfilesPage ctrl={profilesCtrl} />
              ) : (
                <YamlEditorPage ctrl={profilesCtrl} target={route.target} />
              )
            }
          </NavStack>
        </If>

        <If when={primaryTabIndex() === 4}>
          <NavStack
            state={moreStack}
            class="flex-1"
            onChange={() => syncActiveTabFromMobile()}
          >
            {(route) => {
              switch (route.name) {
                case "more-hub":
                  return <MoreHubPage />;
                case "traffic":
                  return <TrafficPage />;
                case "rules":
                  return <RulesPage />;
                case "logs":
                  return <LogsPage />;
                case "toolbox":
                  return <ToolboxPage />;
                case "settings":
                  return <SettingsPage />;
              }
            }}
          </NavStack>
        </If>
      </View>

      <If
        when={mobileAvailable}
        else={
          <If when={!isPushedYamlEditor()}>
            <View
              class="absolute bottom-0 left-0 right-0 px-4 pt-1"
              style={{ paddingBottom: Math.max(8, insets().bottom) }}
            >
              <Tabs
                orientation="horizontal"
                style={GLASS_REGULAR}
                indicatorClass="inset-y-[4px] rounded-full bg-foreground/10"
                class="flex-row rounded-full p-[4px]"
              >
                <Each of={MOBILE_PRIMARY_TABS} key={(tItem) => tItem.id}>
                  {(tab, idx) => {
                    const active = () => primaryTabIndex() === idx();
                    return (
                      <Tab
                        selected={active()}
                        onPress={() => handlePrimaryTabSelect(idx())}
                        class="flex-1 min-h-[44px] items-center justify-center gap-0.5 rounded-full"
                      >
                        <Icon
                          name={tab().icon}
                          size={16}
                          tone={active() ? "primary" : "muted"}
                        />
                        <Text
                          class={`text-[10px] font-semibold ${
                            active() ? "text-primary" : "text-muted-foreground"
                          }`}
                        >
                          {t(tab().labelKey as any)}
                        </Text>
                      </Tab>
                    );
                  }}
                </Each>
              </Tabs>
            </View>
          </If>
        }
      >
        <TabBar
          class="absolute bottom-0 left-0 right-0"
          selectedIndex={primaryTabIndex()}
          hidden={isPushedYamlEditor()}
          onChange={({ index }) => handlePrimaryTabSelect(index)}
          items={MOBILE_PRIMARY_TABS.map((tab) => ({
            title: t(tab.labelKey as any),
            icon: <TabBarIcon symbol={tab.symbol} />,
            selectedIcon: <TabBarIcon symbol={tab.selectedSymbol} />,
          }))}
        />
      </If>

      <QuickRuleModal layout="mobile" />
      <ToastBanner />
    </View>
  );
}
