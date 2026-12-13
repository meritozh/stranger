import { safeAreaInsets, Scroll, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import {
  Card,
  Divider,
  Icon,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  triggerSelectionHaptic,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";
import {
  MORE_MONITOR_ITEMS,
  type MoreMenuItem,
  type MoreSubRouteName,
  MORE_SYSTEM_ITEMS,
  openMoreRoute,
} from "../nav";

function MoreMenuGroup(props: {
  title: string;
  items: MoreMenuItem[];
  onSelect: (id: MoreSubRouteName) => void;
}) {
  return (
    <View class="gap-1.5">
      <Text class="px-1 text-xs font-semibold text-muted-foreground">{props.title}</Text>
      <Card class="p-0 overflow-hidden">
        <Each of={props.items} key={(item) => item.id}>
          {(item, idx) => {
            const countVal = () => item().count?.() ?? null;
            return (
              <View>
                <If when={idx() > 0}>
                  <Divider />
                </If>
                <Button
                  onPress={() => {
                    triggerSelectionHaptic();
                    props.onSelect(item().id);
                  }}
                  class="min-h-[56px] px-4 py-3 flex-row items-center gap-3 active:bg-accent"
                >
                  <View class="size-8 rounded-(--radius) bg-primary/12 items-center justify-center">
                    <Icon name={item().icon} size={16} tone="primary" />
                  </View>
                  <View class="flex-1 min-w-0 gap-0.5">
                    <Text class="text-[15px] font-medium text-foreground">
                      {t(item().labelKey as any)}
                    </Text>
                    <Text class="line-clamp-1 text-xs text-muted-foreground">
                      {t(item().subtitleKey as any)}
                    </Text>
                  </View>
                  <If when={countVal() !== null}>
                    <Text class="text-xs font-medium text-muted-foreground tabular-nums">
                      {String(countVal())}
                    </Text>
                  </If>
                  <Icon name="chevronRight" size={15} tone="muted" />
                </Button>
              </View>
            );
          }}
        </Each>
      </Card>
    </View>
  );
}

export function MoreHubPage() {
  const insets = safeAreaInsets();

  return (
    <NavPage
      title={t("nav.mobileMore")}
      headerLargeTitle
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <Scroll
        class="flex-1 bg-background"
        keyboardDismissMode="on-drag"
        contentClass="px-4 pt-2 gap-5"
        contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
        scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
      >
        <MoreMenuGroup
          title={t("nav.moreSectionMonitor")}
          items={MORE_MONITOR_ITEMS}
          onSelect={(id) => openMoreRoute(id)}
        />
        <MoreMenuGroup
          title={t("nav.moreSectionSystem")}
          items={MORE_SYSTEM_ITEMS}
          onSelect={(id) => openMoreRoute(id)}
        />
      </Scroll>
    </NavPage>
  );
}
