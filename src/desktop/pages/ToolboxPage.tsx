import { Scroll, View } from "nsh";
import { t } from "nsh/i18n";
import { DnsResultBox, IpEndpointCard, SiteProbeCard } from "../../components/ToolboxCards";
import { createToolboxController, type DnsType } from "../../features/toolbox";
import {
  copyTerminalProxyCommand,
  coreStatus,
  flushDnsCacheAction,
  flushFakeIpCacheAction,
} from "../../store/appStore";
import { ActionButton, Card, SectionHeader, SelectField, TextField } from "../../ui";

export function ToolboxPage() {
  const ctrl = createToolboxController();

  return (
    <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
      <Card class="gap-3">
        <SectionHeader
          title={t("toolbox.cacheTitle")}
          subtitle={t("toolbox.cacheSub")}
          right={
            <View class="flex-row items-center gap-2 flex-wrap">
              <ActionButton
                label={t("toolbox.flushFakeIp")}
                icon="refresh"
                size="sm"
                disabled={!coreStatus().running}
                onPress={() => void flushFakeIpCacheAction()}
              />
              <ActionButton
                label={t("toolbox.flushDns")}
                icon="refresh"
                size="sm"
                disabled={!coreStatus().running}
                onPress={() => void flushDnsCacheAction()}
              />
              <ActionButton
                label={t("toolbox.copyTerminalProxy")}
                icon="terminal"
                size="sm"
                onPress={() => void copyTerminalProxyCommand()}
              />
            </View>
          }
        />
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
            <View class="flex-row flex-wrap gap-3">
              <IpEndpointCard title={t("toolbox.ipDirect")} info={res().direct} wide />
              <IpEndpointCard
                title={t("toolbox.ipProxied")}
                info={res().proxied}
                highlight
                wide
              />
            </View>
          )}
        </If>
      </Card>

      <Card class="gap-3">
        <SectionHeader title={t("toolbox.dnsTitle")} subtitle={t("toolbox.dnsSub")} />
        <View class="flex-row items-center gap-2 flex-wrap">
          <TextField
            value={ctrl.dnsDomain()}
            onChange={(v) => ctrl.dnsDomain.set(v)}
            placeholder={t("toolbox.dnsPlaceholder")}
            class="flex-1 min-w-[200px]"
          />
          <SelectField<DnsType>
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
            size="sm"
            busy={ctrl.dnsBusy()}
            onPress={() => void ctrl.runDnsQuery()}
          />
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
          <View class="flex-row flex-wrap gap-2.5">
            <Each of={ctrl.probeItems()} key={(item) => item.name}>
              {(item) => <SiteProbeCard item={item} layout="desktop" />}
            </Each>
          </View>
        </If>
      </Card>
    </Scroll>
  );
}
