import { describe, expect, open, test } from "nsh/test";

describe("Stranger App", () => {
  test("mobile shell uses NavStack push/pop, hides TabBar on pushed YAML editor, and switches locales live", async () => {
    const app = await open("./App.tsx", {
      platform: "ios",
      modules: { "nsh/mobile": { isAvailable: false } },
    });
    expect(app.shows("Live Throughput") || app.shows("实时网络吞吐")).toBe(true);

    // Go to More hub -> push Settings via NavStack
    if (app.shows("More")) {
      await app.press("More");
      await app.waitFor("Settings");
      await app.press("Settings");
    } else {
      await app.press("更多");
      await app.waitFor("设置");
      await app.press("设置");
    }

    // Switch live to Simplified Chinese via Select dropdown and verify pure Chinese UI
    if (app.shows("Language")) {
      await app.press("label:Language");
    } else {
      await app.press("label:界面语言");
    }
    await app.waitFor("简体中文");
    await app.press("简体中文");
    await app.waitFor("代理核心与控制器");
    expect(app.shows("界面语言")).toBe(true);
    expect(app.shows("保存网络参数")).toBe(true);
    expect(app.shows("保存控制器设置")).toBe(true);

    // Native stack back from Settings -> MoreHub, then push Logs, then back to MoreHub
    await app.back();
    await app.waitFor("运行日志");
    await app.press("运行日志");
    await app.waitFor("清空日志");
    await app.back();
    await app.waitFor("分流规则");

    // Switch to Profiles tab and push full-screen YamlEditorPage (bottom tabs hidden while pushed)
    await app.press("配置");
    await app.waitFor("编辑 YAML");
    await app.waitFor("已在编排中");
    expect(app.shows("启用")).toBe(false);
    expect(app.shows("聚合节点")).toBe(false);
    await app.press("编辑 YAML");
    await app.waitFor("保存");
    expect(app.shows("保存")).toBe(true);
    expect(app.shows("首页")).toBe(false);
    await app.back();
    await app.waitFor("订阅链接导入");
    expect(app.shows("首页")).toBe(true);

    // Verify Base, Proxy (Proxy + Proxy Group), Rule (Rule Provider + Rule) tabs
    await app.press("Base");
    await app.waitFor("还没有自定义 Base 配置");
    await app.press("新建 Base 配置");
    await app.waitFor("定义 DNS、嗅探、GeoData 等基础 YAML 参数，保存后可在「合并编排 → Base」中选择使用");
    await app.press("取消");
    await app.waitFor("还没有自定义 Base 配置");

    await app.press("Proxy");
    await app.waitFor("Proxy 节点 (0)");
    await app.waitFor("自定义 Proxy Provider (0)");
    await app.waitFor("自定义 Proxy Group (0)");
    await app.press("新建代理集");
    await app.waitFor("新建代理集 (proxy-provider)");
    await app.waitFor("订阅 URL *");
    await app.press("配置文件");
    await app.waitFor("选择配置文件 *");
    await app.press("label:新建代理集 (proxy-provider) >> text:Proxy");
    await app.waitFor("暂无已启用的 Proxy 节点");
    await app.press("订阅链接");
    await app.waitFor("订阅 URL *");
    await app.press("取消");
    await app.waitFor("自定义 Proxy Group (0)");

    await app.press("新建策略组");
    await app.waitFor("新建自定义策略组");
    await app.press("label:策略组类型");
    await app.waitFor("自动测速 (url-test)");
    await app.press("自动测速 (url-test)");
    await app.waitFor("测速间隔（秒）");
    await app.press("label:成员来源模式");
    await app.waitFor("引用代理集合 (use)");
    await app.press("引用代理集合 (use)");
    await app.waitFor("选择或输入 proxy-provider 名称");
    await app.press("取消");
    await app.waitFor("自定义 Proxy Group (0)");

    await app.press("Rule");
    await app.waitFor("Rule Providers (0)");
    await app.waitFor("自定义分流规则 (0)");
    expect(app.shows("一键导入 Loyalsoldier 规则")).toBe(false);
    expect(
      Boolean(app.texts().find((s) => s.startsWith("YAML 规则补丁"))),
    ).toBe(true);
    await app.press("添加 Rule Provider");
    await app.waitFor("规则集 URL *");
    await app.waitFor("缓存路径 path（可选）");
    expect(app.shows("命中后出站目标 *")).toBe(false);
    expect(app.shows("跳过 DNS 解析 (no-resolve)")).toBe(false);
    await app.press("YAML 批量");
    await app.waitFor("支持一次粘贴多个 rule-providers 定义");
    await app.press("逐条填写");
    await app.waitFor("规则集 URL *");
    await app.press("file");
    await app.waitFor("本地路径 path *");
    await app.press("取消");
    await app.waitFor("Rule Providers (0)");

    // Verify Merge Plan is pure selection across all 5 sections with zero add controls
    await app.press("编排");
    await app.waitFor("内核配置合并编排");
    await app.waitFor("1. Base");
    await app.waitFor("2. Proxy");
    await app.waitFor("3. Proxy Group");
    await app.waitFor("4. Rule Provider");
    await app.waitFor("5. Rule");
    expect(app.shows("Rule Provider 关联规则 (RULE-SET)")).toBe(false);
    expect(app.shows("新建代理集")).toBe(false);
    expect(app.shows("新建策略组")).toBe(false);
    expect(app.shows("添加规则")).toBe(false);
    expect(app.shows("新建 Base 配置")).toBe(false);
    expect(app.shows("添加 Rule Provider")).toBe(false);
    expect(app.shows("添加 Proxy")).toBe(false);

    // Verify Traffic & Rules via More hub, back pops stack, plus QuickRuleModal (including MATCH)
    await app.press("更多");
    await app.waitFor("流量统计");
    await app.press("流量统计");
    await app.waitFor("区间总流量");
    await app.back();
    await app.waitFor("分流规则");

    await app.press("分流规则");
    await app.waitFor("自定义分流规则 (0)");
    await app.press("添加规则");
    await app.waitFor("新建分流规则");
    await app.press("label:匹配类型");
    await app.waitFor("规则集 (RULE-SET)");
    await app.waitFor("全局兜底 (MATCH)");
    await app.press("全局兜底 (MATCH)");
    expect(app.shows("匹配内容 *")).toBe(false);
    await app.press("取消");
    await app.back();
    await app.waitFor("设置");

    // Open Settings via More hub, verify DNS Modal, then switch live to English & restore System
    await app.press("设置");
    await app.waitFor("配置 DNS");
    await app.press("配置 DNS");
    await app.waitFor("DNS 覆写配置");
    await app.press("取消");

    await app.press("label:界面语言");
    await app.waitFor("English");
    await app.press("English");
    await app.waitFor("Core & Controller");
    expect(app.shows("Language")).toBe(true);
    expect(app.shows("Save Network Options")).toBe(true);

    await app.press("label:Language");
    await app.waitFor("System");
    await app.press("System");
  });

  test("desktop macOS shell preserves sidebar navigation and live locale switching", async () => {
    const app = await open("./App.tsx", {
      platform: "macos",
      width: 1200,
      height: 800,
    });
    expect(app.shows("Live Throughput") || app.shows("实时网络吞吐")).toBe(true);

    if (app.shows("Settings")) {
      await app.press("Settings");
      await app.waitFor("Language");
      await app.press("label:Language");
    } else {
      await app.press("设置");
      await app.waitFor("界面语言");
      await app.press("label:界面语言");
    }

    await app.waitFor("简体中文");
    await app.press("简体中文");
    await app.waitFor("代理核心与控制器");

    await app.press("配置管理");
    await app.waitFor("编辑 YAML");
    await app.waitFor("已在编排中");
    expect(app.shows("启用")).toBe(false);
    expect(app.shows("聚合节点")).toBe(false);

    await app.press("Base");
    await app.waitFor("还没有自定义 Base 配置");
    await app.press("新建 Base 配置");
    await app.waitFor("定义 DNS、嗅探、GeoData 等基础 YAML 参数，保存后可在「合并编排 → Base」中选择使用");
    await app.press("取消");

    await app.press("Proxy");
    await app.waitFor("Proxy 节点 (0)");
    await app.waitFor("自定义 Proxy Group (0)");
    await app.press("新建代理集");
    await app.waitFor("新建代理集 (proxy-provider)");
    await app.waitFor("订阅 URL *");
    await app.press("配置文件");
    await app.waitFor("选择配置文件 *");
    await app.press("label:新建代理集 (proxy-provider) >> text:Proxy");
    await app.waitFor("暂无已启用的 Proxy 节点");
    await app.press("订阅链接");
    await app.press("取消");

    await app.press("新建策略组");
    await app.waitFor("新建自定义策略组");
    await app.press("label:策略组类型");
    await app.waitFor("自动测速 (url-test)");
    await app.press("自动测速 (url-test)");
    await app.press("取消");

    await app.press("Rule");
    await app.waitFor("Rule Providers (0)");
    await app.waitFor("自定义分流规则 (0)");
    expect(app.shows("一键导入 Loyalsoldier 规则")).toBe(false);
    await app.press("添加 Rule Provider");
    await app.waitFor("规则集 URL *");
    expect(app.shows("命中后出站目标 *")).toBe(false);
    expect(app.shows("跳过 DNS 解析 (no-resolve)")).toBe(false);
    await app.press("YAML 批量");
    await app.waitFor("支持一次粘贴多个 rule-providers 定义");
    await app.press("取消");
    await app.waitFor("Rule Providers (0)");

    await app.press("添加规则");
    await app.waitFor("新建分流规则");
    await app.waitFor("出站目标 (Target Policy) *");
    await app.press("YAML 批量");
    await app.waitFor("支持标准 Clash / mihomo rules 写法");
    await app.press("取消");

    await app.press("合并编排");
    await app.waitFor("1. Base");
    await app.waitFor("2. Proxy");
    await app.waitFor("3. Proxy Group");
    await app.waitFor("4. Rule Provider");
    await app.waitFor("5. Rule");
    expect(app.shows("Rule Provider 关联规则 (RULE-SET)")).toBe(false);
    expect(app.shows("新建代理集")).toBe(false);
    expect(app.shows("新建策略组")).toBe(false);
    expect(app.shows("添加规则")).toBe(false);
    expect(app.shows("新建 Base 配置")).toBe(false);
    expect(app.shows("添加 Rule Provider")).toBe(false);
    expect(app.shows("添加 Proxy")).toBe(false);

    await app.press("设置");
    await app.waitFor("label:界面语言");
    await app.press("label:界面语言");
    await app.waitFor("English");
    await app.press("English");
    await app.waitFor("Core & Controller");

    await app.press("label:Language");
    await app.waitFor("System");
    await app.press("System");
  });
});
