import { Scroll, signal, Text, View } from "nsh";
import { api } from "../api/native";
import { showToast } from "../store/appStore";
import type { DnsQueryResult, IpCheckResult, SiteProbeItem } from "../types";
import {
  ActionButton,
  Card,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
} from "../ui";

type DnsType = "A" | "AAAA" | "HTTPS" | "TXT" | "CNAME";

export function ToolboxScreen() {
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
      showToast(`IP 检测失败: ${String(err)}`, "error");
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
      showToast(`DNS 查询失败（请确认核心已启动）: ${String(err)}`, "error");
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
      showToast(`连通性检测失败: ${String(err)}`, "error");
    } finally {
      probeBusy.set(false);
    }
  };

  return (
    <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
      {/* 1. Outbound IP Check */}
      <Card class="gap-3">
        <SectionHeader
          title="出口 IP 与归属地检测"
          subtitle="同时探测本机直连 IP 与代理出口 IP，验证分流是否生效"
          right={
            <ActionButton
              label="开始检测"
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
            <View class="flex-row flex-wrap gap-3">
              <IpBox title="直连出口 (DIRECT)" info={res().direct} />
              <IpBox title="代理出口 (PROXY)" info={res().proxied} highlight />
            </View>
          )}
        </If>
      </Card>

      {/* 2. DNS Diagnostics */}
      <Card class="gap-3">
        <SectionHeader
          title="DNS 解析诊断"
          subtitle="通过 mihomo 内置 DNS 引擎查询域名解析结果与耗时"
        />
        <View class="flex-row items-center gap-2 flex-wrap">
          <TextField
            value={dnsDomain()}
            onChange={(v) => dnsDomain.set(v)}
            placeholder="输入域名，如 google.com"
            class="flex-1 min-w-[200px]"
          />
          <ActionButton
            label="查询 DNS"
            variant="primary"
            size="sm"
            busy={dnsBusy()}
            onPress={() => void runDnsQuery()}
          />
        </View>
        <SegmentedControl<DnsType>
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
        />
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
                    状态码 {r().response.Status ?? 0}，无 Answer 记录。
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

      {/* 3. Service Connectivity Probe */}
      <Card class="gap-3">
        <SectionHeader
          title="常用服务连通性与延迟测速"
          subtitle="通过当前代理端口并发检测 AI / 流媒体 / 开发服务可达性"
          right={
            <ActionButton
              label="一键测速"
              icon="bolt"
              variant="primary"
              size="sm"
              busy={probeBusy()}
              onPress={() => void runSiteProbes()}
            />
          }
        />
        <If when={probeItems().length > 0}>
          <View class="flex-row flex-wrap gap-2.5">
            <Each of={probeItems()} key={(item) => item.name}>
              {(item) => (
                <View class="w-[48%] md:w-[31.8%] rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1.5">
                  <View class="flex-row items-center justify-between gap-2">
                    <Text class="text-[13px] font-semibold text-foreground">
                      {item().name}
                    </Text>
                    <StatusPill
                      label={item().ok ? `${item().latencyMs} ms` : "失败"}
                      tone={
                        !item().ok
                          ? "destructive"
                          : item().latencyMs < 350
                            ? "success"
                            : "warning"
                      }
                    />
                  </View>
                  <Text class="text-[11px] text-muted-foreground">
                    {item().category} · {item().ok ? `HTTP ${item().status}` : item().error ?? "不可达"}
                  </Text>
                </View>
              )}
            </Each>
          </View>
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
      class={`flex-1 min-w-[220px] rounded-(--radius) border p-3.5 gap-1.5 ${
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
        {props.info.error ? `错误：${props.info.error}` : props.info.isp}
      </Text>
    </View>
  );
}