import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "../api/native";
import {
  ActionButton,
  Card,
  SectionHeader,
  SegmentedControl,
  StatusPill,
} from "../components/ui";
import { showToast } from "../store/appStore";
import type { DnsQueryResult, IpCheckResult, SiteProbeItem } from "../types";

type DnsType = "A" | "AAAA" | "HTTPS" | "TXT" | "CNAME";

export function ToolboxScreen() {
  // 1. IP Check
  const ipBusy = signal(false);
  const ipResult = signal<IpCheckResult | null>(null);

  // 2. DNS Query
  const dnsDomain = signal("openai.com");
  const dnsType = signal<DnsType>("A");
  const dnsBusy = signal(false);
  const dnsResult = signal<DnsQueryResult | null>(null);

  // 3. Site Connectivity Probes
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
    <Scroll class="flex-1" contentClass="p-4 md:p-6 gap-4 pb-10">
      {/* 1. Outbound IP Check */}
      <Card class="gap-3">
        <SectionHeader
          title="出口 IP 与归属地检测"
          subtitle="同时探测本机直连 IP 与代理出口 IP，验证分流是否生效"
          right={
            <ActionButton
              label="开始检测"
              variant="primary"
              size="sm"
              busy={ipBusy()}
              onPress={() => runIpCheck()}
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
          <Input
            value={dnsDomain()}
            onChange={({ value }) => dnsDomain.set(value)}
            placeholder="输入域名，如 google.com"
            autoCapitalize="none"
            autoCorrect={false}
            class="flex-1 min-w-[180px] rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
          />
          <ActionButton
            label="查询 DNS"
            variant="primary"
            size="sm"
            busy={dnsBusy()}
            onPress={() => runDnsQuery()}
          />
        </View>
        <SegmentedControl<DnsType>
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
            <View class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 gap-2">
              <View class="flex-row items-center justify-between">
                <Text class="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {r().domain} ({r().type})
                </Text>
                <StatusPill label={`${r().latencyMs} ms`} tone="emerald" />
              </View>
              <If
                when={(r().response.Answer?.length ?? 0) > 0}
                else={
                  <Text class="text-xs text-slate-500">
                    状态码 {r().response.Status ?? 0}，无 Answer 记录。
                  </Text>
                }
              >
                <View class="gap-1">
                  <Each of={r().response.Answer ?? []} key={(a, i) => `${i}-${a.data}`}>
                    {(ans) => (
                      <View class="flex-row items-center justify-between gap-2 py-0.5">
                        <Text
                          class="flex-1 text-xs text-slate-800 dark:text-slate-200"
                          style={{ fontFamily: "Menlo" }}
                        >
                          {ans().data ?? "-"}
                        </Text>
                        <Text class="text-[11px] text-slate-400 tabular-nums">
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
              variant="primary"
              size="sm"
              busy={probeBusy()}
              onPress={() => runSiteProbes()}
            />
          }
        />
        <If when={probeItems().length > 0}>
          <View class="flex-row flex-wrap gap-2.5">
            <Each of={probeItems()} key={(item) => item.name}>
              {(item) => (
                <View class="w-[48%] md:w-[31.8%] rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 gap-1.5">
                  <View class="flex-row items-center justify-between gap-2">
                    <Text class="text-sm font-bold text-slate-900 dark:text-slate-50">
                      {item().name}
                    </Text>
                    <StatusPill
                      label={item().ok ? `${item().latencyMs} ms` : "失败"}
                      tone={
                        !item().ok
                          ? "rose"
                          : item().latencyMs < 350
                            ? "emerald"
                            : "amber"
                      }
                    />
                  </View>
                  <Text class="text-[11px] text-slate-500 dark:text-slate-400">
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
      class={`flex-1 min-w-[220px] rounded-xl border p-3.5 gap-1.5 ${
        props.highlight
          ? "border-stash-500/35 bg-stash-500/6"
          : "border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50"
      }`}
    >
      <View class="flex-row items-center justify-between">
        <Text class="text-xs font-bold text-slate-700 dark:text-slate-200">{props.title}</Text>
        <Text class="text-[11px] text-slate-400 tabular-nums">{props.info.latencyMs} ms</Text>
      </View>
      <Text
        class="text-base font-extrabold text-slate-950 dark:text-white tabular-nums"
        style={{ fontFamily: "Menlo" }}
      >
        {props.info.ip}
      </Text>
      <Text class="text-xs text-slate-600 dark:text-slate-300">
        {props.info.country} · {props.info.city}
      </Text>
      <Text class="line-clamp-1 text-[11px] text-slate-400">
        {props.info.error ? `错误：${props.info.error}` : props.info.isp}
      </Text>
    </View>
  );
}