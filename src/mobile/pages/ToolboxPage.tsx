import { safeAreaInsets, Scroll, View } from "nsh";
import { NavPage } from "nsh/base";
import { t } from "nsh/i18n";
import { DnsResultBox, IpEndpointCard, SiteProbeCard } from "../../components/ToolboxCards";
import { createToolboxController, type DnsType } from "../../features/toolbox";
import {
  coreStatus,
  flushDnsCacheAction,
  flushFakeIpCacheAction,
} from "../../store/appStore";
import {
  ActionButton,
  Card,
  chunkPairs,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SectionHeader,
  SelectField,
  TextField,
} from "../../ui";
import {
  StandardHeaderActionsFallback,
  standardMobileHeaderRightItems,
} from "../components/MobileNavHeader";

export function ToolboxPage() {
  const insets = safeAreaInsets();
  const ctrl = createToolboxController();

  return (
    <NavPage
      title={t("nav.toolbox")}
      headerLargeTitle={false}
      popOnSwipe
      ios={{ headerRightItems: standardMobileHeaderRightItems() }}
      headerRight={<StandardHeaderActionsFallback />}
    >
      <Scroll
        class="flex-1 bg-background"
        keyboardDismissMode="on-drag"
        contentClass="px-4 pt-2 gap-4"
        contentStyle={{ paddingBottom: mobileScrollBottomPadding(insets().bottom) }}
        scrollbarInset={{ bottom: mobileScrollbarBottomInset(insets().bottom) }}
      >
        <Card class="gap-3">
          <SectionHeader
            title={t("toolbox.cacheTitle")}
            subtitle={t("toolbox.cacheSub")}
          />
          <View class="flex-row items-center gap-2">
            <View class="flex-1">
              <ActionButton
                fullWidth
                label={t("toolbox.flushFakeIp")}
                icon="refresh"
                size="sm"
                disabled={!coreStatus().running}
                onPress={() => void flushFakeIpCacheAction()}
              />
            </View>
            <View class="flex-1">
              <ActionButton
                fullWidth
                label={t("toolbox.flushDns")}
                icon="refresh"
                size="sm"
                disabled={!coreStatus().running}
                onPress={() => void flushDnsCacheAction()}
              />
            </View>
          </View>
        </Card>

        <Card class="gap-3">
          <SectionHeader
            title={t("toolbox.ipTitle")}
            subtitle={t("toolbox.ipSub")}
            right={
              <ActionButton
                label={t("toolbox.ipAction")}
                icon="globe"
                variant="primary"
                size="sm"
                busy={ctrl.ipBusy()}
                onPress={() => void ctrl.runIpCheck()}
              />
            }
          />
          <If when={ctrl.ipResult()}>
            {(res) => (
              <View class="gap-3">
                <IpEndpointCard title={t("toolbox.ipDirect")} info={res().direct} />
                <IpEndpointCard
                  title={t("toolbox.ipProxied")}
                  info={res().proxied}
                  highlight
                />
              </View>
            )}
          </If>
        </Card>

        <Card class="gap-3">
          <SectionHeader title={t("toolbox.dnsTitle")} subtitle={t("toolbox.dnsSub")} />
          <View class="gap-2.5">
            <TextField
              value={ctrl.dnsDomain()}
              onChange={(v) => ctrl.dnsDomain.set(v)}
              placeholder={t("toolbox.dnsPlaceholder")}
              keyboardType="url"
              returnKeyType="search"
              onSubmit={() => void ctrl.runDnsQuery()}
            />
            <View class="flex-row items-center justify-between gap-2.5">
              <SelectField<DnsType>
                compact
                options={[
                  { value: "A", label: "A" },
                  { value: "AAAA", label: "AAAA" },
                  { value: "HTTPS", label: "HTTPS" },
                  { value: "CNAME", label: "CNAME" },
                  { value: "TXT", label: "TXT" },
                ]}
                value={ctrl.dnsType}
                onChange={(v) => ctrl.dnsType.set(v)}
                widthClass="w-28"
              />
              <ActionButton
                label={t("toolbox.dnsAction")}
                variant="primary"
                size="md"
                busy={ctrl.dnsBusy()}
                onPress={() => void ctrl.runDnsQuery()}
              />
            </View>
          </View>
          <If when={ctrl.dnsResult()}>
            {(r) => <DnsResultBox result={r} />}
          </If>
        </Card>

        <Card class="gap-3">
          <SectionHeader
            title={t("toolbox.probeTitle")}
            subtitle={t("toolbox.probeSub")}
            right={
              <ActionButton
                label={t("toolbox.probeAction")}
                icon="bolt"
                variant="primary"
                size="sm"
                busy={ctrl.probeBusy()}
                onPress={() => void ctrl.runSiteProbes()}
              />
            }
          />
          <If when={ctrl.probeItems().length > 0}>
            <View class="gap-2.5">
              <Each of={chunkPairs(ctrl.probeItems())} key={(pair) => pair[0].name}>
                {(pair) => (
                  <View class="flex-row gap-2.5">
                    <SiteProbeCard item={() => pair()[0]} layout="mobile" />
                    <If when={pair()[1] !== null} else={<View class="flex-1" />}>
                      <SiteProbeCard item={() => pair()[1]!} layout="mobile" />
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </Card>
      </Scroll>
    </NavPage>
  );
}
