import { describe, expect, open, test } from "nsh/test";

describe("Stranger App", () => {
  test("mobile shell renders dashboard, navigates More hub, switches locales live, and opens sheets", async () => {
    const app = await open("./App.tsx", {
      platform: "ios",
      modules: { "nsh/mobile": { isAvailable: false } },
    });
    expect(app.shows("Live Throughput") || app.shows("实时网络吞吐")).toBe(true);

    // Go to Settings (works whether initial system locale is en or zh)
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

    // Return to More hub and open Logs
    await app.press("更多");
    await app.waitFor("运行日志");
    await app.press("运行日志");
    await app.waitFor("清空日志");

    // Open Profiles & YAML Editor in Chinese
    await app.press("配置");
    await app.waitFor("编辑 YAML");
    await app.press("编辑 YAML");
    await app.waitFor("返回列表");
    expect(app.shows("保存")).toBe(true);
    await app.press("返回列表");

    // Verify Custom Nodes & Merge Plan sub-tabs render cleanly
    await app.press("节点");
    await app.waitFor("还没有自建节点");
    await app.press("编排");
    await app.waitFor("内核配置合并编排");

    // Verify Traffic & Rules via More hub, plus QuickRuleModal
    await app.press("更多");
    await app.waitFor("流量统计");
    await app.press("流量统计");
    await app.waitFor("区间总流量");

    await app.press("更多");
    await app.waitFor("分流规则");
    await app.press("分流规则");
    await app.waitFor("自定义分流规则 (0)");
    await app.press("添加规则");
    await app.waitFor("新建分流规则");
    await app.press("取消");

    // Open Settings via More hub, verify DNS Modal, then switch live to English
    await app.press("更多");
    await app.waitFor("设置");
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

    // Restore System language so saved settings stay untouched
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