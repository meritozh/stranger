import { computed, Scroll, signal, Text, View } from "nsh";
import { api } from "../api/native";
import {
  refreshRules,
  ruleProviders,
  rules,
  showToast,
} from "../store/appStore";
import type { RuleItem } from "../types";
import {
  ActionButton,
  Card,
  EmptyState,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
} from "../ui";

type TypeFilter = "ALL" | "DOMAIN" | "IP" | "RULE-SET" | "MATCH";

function matchDomainAgainstRules(domain: string, list: RuleItem[]): RuleItem | null {
  const target = domain.trim().toLowerCase();
  if (!target) return null;
  for (const r of list) {
    const t = r.type.toUpperCase();
    const p = (r.payload || "").toLowerCase();
    if (t === "DOMAIN" && target === p) return r;
    if (t === "DOMAIN-SUFFIX" && (target === p || target.endsWith(`.${p}`))) return r;
    if (t === "DOMAIN-KEYWORD" && p && target.includes(p)) return r;
    if (t === "MATCH") return r;
  }
  return null;
}

export function RulesScreen() {
  const search = signal("");
  const typeFilter = signal<TypeFilter>("ALL");
  const testDomain = signal("");
  const updatingProvider = signal<string | null>(null);

  const providers = computed(() => Object.values(ruleProviders()));

  const filteredRules = computed(() => {
    const q = search().trim().toLowerCase();
    const tf = typeFilter();
    return rules()
      .filter((r) => {
        const upper = r.type.toUpperCase();
        if (tf === "DOMAIN" && !upper.includes("DOMAIN")) return false;
        if (tf === "IP" && !upper.includes("IP") && !upper.includes("GEOIP")) return false;
        if (tf === "RULE-SET" && !upper.includes("RULE-SET")) return false;
        if (tf === "MATCH" && upper !== "MATCH") return false;
        if (q) {
          const hay = `${r.type} ${r.payload} ${r.proxy}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice(0, 200);
  });

  const matchedRule = computed(() => matchDomainAgainstRules(testDomain(), rules()));

  const handleUpdateProvider = async (name: string) => {
    updatingProvider.set(name);
    try {
      await api.updateRuleProvider(name);
      await refreshRules();
      showToast(`已更新规则集：${name}`, "success");
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      updatingProvider.set(null);
    }
  };

  const proxyTone = (proxy: string): "success" | "destructive" | "primary" => {
    const p = proxy.toUpperCase();
    if (p === "DIRECT") return "success";
    if (p === "REJECT" || p === "REJECT-DROP") return "destructive";
    return "primary";
  };

  return (
    <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
      {/* Domain Match Tester */}
      <Card class="gap-3">
        <SectionHeader
          title="分流规则测试器"
          subtitle="输入任意域名，即时预览按当前规则表会命中的首条分流策略"
        />
        <TextField
          value={testDomain()}
          onChange={(v) => testDomain.set(v)}
          placeholder="例如 openai.com / apple.com / github.com"
        />
        <If when={testDomain().trim().length > 0}>
          <If
            when={matchedRule()}
            else={
              <Text class="text-xs text-muted-foreground">当前加载的规则表中未匹配到规则。</Text>
            }
          >
            {(m) => (
              <View class="flex-row items-center justify-between rounded-(--radius) border border-primary/30 bg-primary/10 px-3 py-2.5">
                <View class="flex-1 gap-0.5">
                  <Text class="text-xs font-semibold text-foreground">
                    命中：{m().type} {m().payload ? `· ${m().payload}` : ""}
                  </Text>
                  <Text class="text-[11px] text-muted-foreground">
                    匹配域名 {testDomain().trim()}
                  </Text>
                </View>
                <StatusPill label={m().proxy} tone={proxyTone(m().proxy)} />
              </View>
            )}
          </If>
        </If>
      </Card>

      {/* Rule Providers */}
      <If when={providers().length > 0}>
        <Card>
          <SectionHeader title={`规则集 (Rule Providers · ${providers().length})`} />
          <View class="gap-2">
            <Each of={providers()} key={(p) => p.name}>
              {(p) => (
                <View class="flex-row items-center justify-between rounded-(--radius) border border-border bg-surface-elevated px-3 py-2.5">
                  <View class="gap-0.5">
                    <Text class="text-[13px] font-semibold text-foreground">{p().name}</Text>
                    <Text class="text-xs text-muted-foreground">
                      {p().behavior ?? "classical"} · {p().ruleCount ?? 0} 条规则
                    </Text>
                  </View>
                  <ActionButton
                    label="更新"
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

      {/* Rule Search & List */}
      <Card class="p-3.5 gap-3">
        <View class="flex-row items-center gap-2">
          <TextField
            search
            value={search()}
            onChange={(v) => search.set(v)}
            placeholder={`搜索 ${rules().length} 条规则…`}
            class="flex-1"
          />
          <ActionButton
            label="刷新"
            icon="refresh"
            size="sm"
            onPress={() => void refreshRules()}
          />
        </View>
        <SegmentedControl<TypeFilter>
          compact
          options={[
            { value: "ALL", label: "全部" },
            { value: "DOMAIN", label: "域名" },
            { value: "IP", label: "IP / Geo" },
            { value: "RULE-SET", label: "规则集" },
            { value: "MATCH", label: "兜底" },
          ]}
          value={typeFilter}
          onChange={(v) => typeFilter.set(v)}
        />
      </Card>

      <If
        when={filteredRules().length > 0}
        else={
          <EmptyState
            icon="filter"
            title="暂无生效规则"
            description="启动代理核心后将自动同步当前生效的完整分流规则列表。"
          />
        }
      >
        <Card class="p-0 overflow-hidden">
          <View>
            <Each of={filteredRules()} key={(r, i) => `${i}-${r.type}-${r.payload}`}>
              {(r) => (
                <View class="flex-row items-center justify-between gap-3 px-4 py-3 border-b border-border">
                  <View class="flex-1 gap-0.5">
                    <Text class="text-xs font-semibold text-foreground">
                      {r().payload || "(全局兜底)"}
                    </Text>
                    <Text class="text-[11px] text-muted-foreground">
                      {r().type}
                      {r().size ? ` · ${r().size} 条` : ""}
                    </Text>
                  </View>
                  <StatusPill label={r().proxy} tone={proxyTone(r().proxy)} />
                </View>
              )}
            </Each>
          </View>
        </Card>
      </If>
    </Scroll>
  );
}