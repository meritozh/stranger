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
    await app.waitFor("网络扩展与本地控制器");
    expect(app.shows("界面语言")).toBe(true);
    expect(app.shows("域名嗅探（Sniffer）")).toBe(true);
    expect(app.shows("GeoIP / GeoSite 自动更新")).toBe(true);
    expect(app.shows("切换节点时自动断开旧连接")).toBe(true);
    expect(app.shows("端口与内核进阶参数")).toBe(true);
    expect(app.shows("局域网扫码同步（macOS → iOS）")).toBe(true);
    expect(app.shows("异常流量与流媒体监控")).toBe(true);
    expect(app.shows("排障与版本更新")).toBe(true);
    expect(app.shows("远程控制器")).toBe(false);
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
    await app.waitFor("当前启用");
    expect(app.shows("Base")).toBe(false);
    expect(app.shows("编排")).toBe(false);
    await app.press("编辑 YAML");
    await app.waitFor("保存");
    expect(app.shows("保存")).toBe(true);
    expect(app.shows("首页")).toBe(false);
    await app.back();
    await app.waitFor("订阅链接导入");
    expect(app.shows("首页")).toBe(true);

    // Switch to unified Custom YAML tab and verify patch creation modal
    await app.press("自定义 YAML");
    await app.waitFor("新建 YAML 补丁");
    expect(
      Boolean(app.texts().find((s) => s.startsWith("自定义 YAML 补丁"))),
    ).toBe(true);
    await app.press("新建 YAML 补丁");
    await app.waitFor("新建自定义 YAML 补丁");
    await app.press("取消");
    await app.waitFor("新建 YAML 补丁");
    if (app.shows("编辑 YAML")) {
      await app.press("编辑 YAML >> nth=0");
      await app.waitFor("名称");
      await app.waitFor("说明（可选）");
      await app.back();
      await app.waitFor("新建 YAML 补丁");
    }

    // Verify Traffic & Rules via More hub, back pops stack
    await app.press("更多");
    await app.waitFor("流量统计");
    await app.press("流量统计");
    await app.waitFor("区间总流量");
    expect(app.shows("按服务")).toBe(true);
    expect(app.shows("流媒体")).toBe(true);
    expect(app.shows("MATCH 代理")).toBe(true);
    expect(app.shows("流媒体流量")).toBe(true);
    await app.back();
    await app.waitFor("分流规则");

    await app.press("分流规则");
    await app.waitFor("分流规则测试器");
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
    await app.waitFor("Network Extension & Local Controller");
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
    await app.waitFor("网络扩展与本地控制器");
    expect(app.shows("桌面行为与菜单栏")).toBe(true);
    expect(app.shows("开机自动启动")).toBe(true);
    expect(app.shows("端口与内核进阶参数")).toBe(true);
    expect(app.shows("局域网扫码同步（macOS → iOS）")).toBe(true);
    expect(app.shows("命令行工具（stranger CLI）")).toBe(true);
    expect(app.shows("排障与版本更新")).toBe(true);
    expect(app.shows("远程控制器")).toBe(false);

    await app.press("配置管理");
    await app.waitFor("编辑 YAML");
    await app.waitFor("当前启用");
    expect(app.shows("Base")).toBe(false);
    expect(app.shows("合并编排")).toBe(false);

    const yamlTabLabel = app.texts().find((s) => s.startsWith("自定义 YAML ("));
    expect(Boolean(yamlTabLabel)).toBe(true);
    await app.press(yamlTabLabel!);
    await app.waitFor("新建 YAML 补丁");
    await app.press("新建 YAML 补丁");
    await app.waitFor("新建自定义 YAML 补丁");
    await app.press("取消");
    if (app.shows("编辑 YAML")) {
      await app.press("编辑 YAML >> nth=0");
      await app.waitFor("名称");
      await app.waitFor("说明（可选）");
      await app.press("返回列表");
      await app.waitFor("新建 YAML 补丁");
    }

    await app.press("流量统计");
    await app.waitFor("区间总流量");
    expect(app.shows("按服务")).toBe(true);
    expect(app.shows("流媒体")).toBe(true);
    expect(app.shows("MATCH 代理")).toBe(true);
    expect(app.shows("流媒体流量")).toBe(true);

    await app.press("设置");
    await app.waitFor("label:界面语言");
    expect(app.shows("域名嗅探（Sniffer）")).toBe(true);
    expect(app.shows("GeoIP / GeoSite 自动更新")).toBe(true);
    expect(app.shows("异常流量与流媒体监控")).toBe(true);
    await app.press("label:界面语言");
    await app.waitFor("English");
    await app.press("English");
    await app.waitFor("Network Extension & Local Controller");

    await app.press("label:Language");
    await app.waitFor("System");
    await app.press("System");
  });
});