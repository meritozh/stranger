import { describe, expect, open, test } from "nsh/test";

describe("Stranger App", () => {
  test("renders Stash-style dashboard and navigates across all views", async () => {
    const app = await open("./App.tsx");
    expect(app.shows("出站模式")).toBe(true);
    expect(app.shows("实时网络吞吐")).toBe(true);
    expect(app.shows("策略组快览")).toBe(true);

    // Navigate to Proxies
    await app.press("策略");
    expect(app.shows("代理核心未运行") || app.shows("测速")).toBe(true);

    // Navigate to Connections & Logs
    await app.press("连接");
    expect(app.shows("暂无连接记录") || app.shows("断开全部")).toBe(true);

    // Navigate to Profiles & Overrides and open YAML code editor
    await app.press("配置");
    expect(app.shows("预览最终合成 YAML")).toBe(true);
    await app.waitFor("编辑 YAML");
    await app.press("编辑 YAML");
    await app.waitFor("返回列表");
    expect(app.shows("保存并热重载")).toBe(true);
    await app.press("返回列表");

    // Navigate to More -> Rules / Logs / Toolbox / Settings
    await app.press("更多");
    expect(app.shows("分流规则测试器")).toBe(true);

    await app.press("日志");
    expect(app.shows("清空日志")).toBe(true);

    await app.press("工具箱");
    expect(app.shows("出口 IP 与归属地检测")).toBe(true);
    expect(app.shows("DNS 解析诊断")).toBe(true);

    await app.press("设置");
    expect(app.shows("代理核心与控制器")).toBe(true);
    expect(app.shows("代理端口与 TUN 参数")).toBe(true);
  });
});
