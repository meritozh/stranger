import { describe, expect, open, test } from "nsh/test";

describe("Stranger App", () => {
  test("renders dashboard, switches between Chinese and English live, and opens YAML editor", async () => {
    const app = await open("./App.tsx");
    expect(app.shows("Live Throughput") || app.shows("实时网络吞吐")).toBe(true);

    // Go to Settings (works whether initial system locale is en or zh)
    if (app.shows("More")) {
      await app.press("More");
      await app.press("Settings");
    } else {
      await app.press("更多");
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

    // Check Logs & Profiles YAML Editor in Chinese
    await app.press("日志");
    await app.waitFor("清空日志");

    await app.press("配置");
    await app.waitFor("编辑 YAML");
    await app.press("编辑 YAML");
    await app.waitFor("返回列表");
    expect(app.shows("保存并热重载")).toBe(true);
    await app.press("返回列表");

    // Switch live to English via Select dropdown and verify pure English UI
    await app.press("更多");
    await app.press("设置");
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
});