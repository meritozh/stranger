import { platform, safeAreaInsets, Scroll, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { api } from "../api/native";
import { showToast } from "../store/appStore";
import type { DnsQueryResult, IpCheckResult, SiteProbeItem } from "../types";
import {
  ActionButton,
  Card,
  chunkPairs,
  mobileScrollbarBottomInset,
  mobileScrollBottomPadding,
  SectionHeader,
  SelectField,
  StatusPill,
  TextField,
} from "../ui";

type DnsType = "A" | "AAAA" | "HTTPS" | "TXT" | "CNAME";

export function ToolboxScreen() {
  const insets = safeAreaInsets();
  const ipBusy = signal(false);
  const ipResult = signal<IpCheckResult | null>(null);

  const dnsDomain = signal("openai.com");
  const dnsType = signal<DnsType>("A");
  const dnsBusy = signal(false);
  const dnsResult = signal<DnsQueryResult | null>(null);

  const probeBusy = signal(false);
  const probeItems = signal<SiteProbeItem[]>([]);

  const runIpCheck = async () => {
    ipBusy.set(true);
    try {
      const res = await api.checkIp();
      ipResult.set(res);
    } catch (err) {
      showToast(t("toast.ipCheckFailed", { err: String(err) }), "error");
    } finally {
      ipBusy.set(false);
    }
  };

  const runDnsQuery = async () => {
    const dom = dnsDomain().trim();
    if (!dom) return;
    dnsBusy.set(true);
    try {
      const res = await api.dnsQuery(dom, dnsType());
      dnsResult.set(res);
    } catch (err) {
      showToast(t("toast.dnsQueryFailed", { err: String(err) }), "error");
    } finally {
      dnsBusy.set(false);
    }
  };

  const runSiteProbes = async () => {
    probeBusy.set(true);
    try {
      const res = await api.probeSites(true);
      probeItems.set(res.items);
    } catch (err) {
      showToast(t("toast.probeFailed", { err: String(err) }), "error");
    } finally {
      probeBusy.set(false);
    }
  };

  const renderProbeCard = (item: () => SiteProbeItem) => (
    <View
      class={`${
        platform.desktop ? "w-[48%] md:w-[31.8%]" : "flex-1 min-w-0"
      } rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1.5`}
    >
      <View class="flex-row items-center justify-between gap-2">
        <Text class="flex-1 min-w-0 line-clamp-1 text-[13px] font-semibold text-foreground">
          {item().name}
        </Text>
        <StatusPill
          label={item().ok ? `${item().latencyMs} ms` : t("status.failed")}
          tone={
            !item().ok
              ? "destructive"
              : item().latencyMs < 350
                ? "success"
                : "warning"
          }
        />
      </View>
      <Text class="line-clamp-1 text-[11px] text-muted-foreground">
        {item().category} ·{" "}
        {item().ok ? `HTTP ${item().status}` : item().error ?? t("status.unreachable")}
      </Text>
    </View>
  );

  return (
    <Scroll
      class="flex-1"
      keyboardDismissMode="on-drag"
      contentClass={`${platform.desktop ? "px-6 pb-10" : "px-4"} pt-2 gap-4`}
      contentStyle={
        platform.desktop ? undefined : { paddingBottom: mobileScrollBottomPadding(insets().bottom) }
      }
      scrollbarInset={
        platform.desktop ? undefined : { bottom: mobileScrollbarBottomInset(insets().bottom) }
      }
    >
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
              busy={ipBusy()}
              onPress={() => void runIpCheck()}
            />
          }
        />
        <If when={ipResult()}>
          {(res) => (
            <View class={platform.desktop ? "flex-row flex-wrap gap-3" : "gap-3"}>
              <IpBox title={t("toolbox.ipDirect")} info={res().direct} />
              <IpBox title={t("toolbox.ipProxied")} info={res().proxied} highlight />
            </View>
          )}
        </If>
      </Card>

      <Card class="gap-3">
        <SectionHeader
          title={t("toolbox.dnsTitle")}
          subtitle={t("toolbox.dnsSub")}
        />
        <If
          when={platform.desktop}
          else={
            <View class="gap-2.5">
              <TextField
                value={dnsDomain()}
                onChange={(v) => dnsDomain.set(v)}
                placeholder={t("toolbox.dnsPlaceholder")}
                keyboardType="url"
                returnKeyType="search"
                onSubmit={() => void runDnsQuery()}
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
                  value={dnsType}
                  onChange={(v) => dnsType.set(v)}
                  widthClass="w-28"
                />
                <ActionButton
                  label={t("toolbox.dnsAction")}
                  variant="primary"
                  size="md"
                  busy={dnsBusy()}
                  onPress={() => void runDnsQuery()}
                />
              </View>
            </View>
          }
        >
          <View class="flex-row items-center gap-2 flex-wrap">
            <TextField
              value={dnsDomain()}
              onChange={(v) => dnsDomain.set(v)}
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
              value={dnsType}
              onChange={(v) => dnsType.set(v)}
              widthClass="w-28"
            />
            <ActionButton
              label={t("toolbox.dnsAction")}
              variant="primary"
              size="sm"
              busy={dnsBusy()}
              onPress={() => void runDnsQuery()}
            />
          </View>
        </If>
        <If when={dnsResult()}>
          {(r) => (
            <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-2">
              <View class="flex-row items-center justify-between">
                <Text class="text-xs font-semibold text-foreground">
                  {r().domain} ({r().type})
                </Text>
                <StatusPill label={`${r().latencyMs} ms`} tone="success" />
              </View>
              <If
                when={(r().response.Answer?.length ?? 0) > 0}
                else={
                  <Text class="text-xs text-muted-foreground">
                    {t("toolbox.dnsNoAnswer", { status: r().response.Status ?? 0 })}
                  </Text>
                }
              >
                <View class="gap-1">
                  <Each of={r().response.Answer ?? []} key={(a, i) => `${i}-${a.data}`}>
                    {(ans) => (
                      <View class="flex-row items-center justify-between gap-2 py-0.5">
                        <Text
                          class="flex-1 text-xs text-foreground"
                          style={{ fontFamily: "Menlo" }}
                        >
                          {ans().data ?? "-"}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground tabular-nums">
                          TTL {ans().TTL ?? 0}s
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>
              </If>
            </View>
          )}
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
              busy={probeBusy()}
              onPress={() => void runSiteProbes()}
            />
          }
        />
        <If when={probeItems().length > 0}>
          <If
            when={platform.desktop}
            else={
              <View class="gap-2.5">
                <Each of={chunkPairs(probeItems())} key={(pair) => pair[0].name}>
                  {(pair) => (
                    <View class="flex-row gap-2.5">
                      {renderProbeCard(() => pair()[0])}
                      <If when={pair()[1] !== null} else={<View class="flex-1" />}>
                        {renderProbeCard(() => pair()[1]!)}
                      </If>
                    </View>
                  )}
                </Each>
              </View>
            }
          >
            <View class="flex-row flex-wrap gap-2.5">
              <Each of={probeItems()} key={(item) => item.name}>
                {(item) => renderProbeCard(item)}
              </Each>
            </View>
          </If>
        </If>
      </Card>
    </Scroll>
  );
}

function IpBox(props: {
  title: string;
  info: IpCheckResult["direct"];
  highlight?: boolean;
}) {
  return (
    <View
      class={`${
        platform.desktop ? "flex-1 min-w-[220px]" : ""
      } rounded-(--radius) border p-3.5 gap-1.5 ${
        props.highlight
          ? "border-primary/40 bg-primary/8"
          : "border-border bg-surface-elevated"
      }`}
    >
      <View class="flex-row items-center justify-between">
        <Text class="text-xs font-semibold text-foreground">{props.title}</Text>
        <Text class="text-[11px] text-muted-foreground tabular-nums">
          {props.info.latencyMs} ms
        </Text>
      </View>
      <Text
        class="text-base font-bold text-foreground tabular-nums"
        style={{ fontFamily: "Menlo" }}
      >
        {props.info.ip}
      </Text>
      <Text class="text-xs text-foreground">
        {props.info.country} · {props.info.city}
      </Text>
      <Text class="line-clamp-1 text-[11px] text-muted-foreground">
        {props.info.error
          ? t("toolbox.ipError", { err: props.info.error })
          : props.info.isp}
      </Text>
    </View>
  );
}