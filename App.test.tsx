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

  test("desktop disables start/stop buttons across the entire async VPN start and stop flow", async () => {
    let statusState = {
      running: false,
      controllerReachable: false,
      coreVersion: null as string | null,
      platform: "macos",
      vpnOnDemand: false,
      controllerUrl: "http://127.0.0.1:9090",
      mode: "rule",
      vpnStatus: "disconnected",
      dataDir: "/tmp/stranger",
      lastError: null as string | null,
    };

    let startCalls = 0;
    let stopCalls = 0;

    const mockSettings = {
      controllerPort: 9090,
      controllerSecret: "",
      mixedPort: 7890,
      httpPort: 0,
      socksPort: 0,
      authentication: [],
      allowLan: false,
      ipv6: true,
      unifiedDelay: true,
      snifferEnabled: true,
      geoAutoUpdate: true,
      geoUpdateInterval: 168,
      geoxUrl: { mmdb: "", geoip: "", geosite: "", asn: "" },
      findProcessMode: "strict",
      tunExcludedRoutes: [],
      autoCloseConnections: true,
      startMinimized: false,
      closeToTray: true,
      dnsOverrideEnabled: false,
      outboundMode: "rule",
      logLevel: "info",
      logMaxEntries: 1000,
      logMaxDiskMb: 4,
      vpnOnDemand: false,
      theme: "system",
      language: "en",
      coreRepo: "meritozh/stranger-core",
      latencyTestUrl: "https://www.gstatic.com/generate_204",
    };

    const mockNative = {
      "StrangerCore.platform": "macos",
      "StrangerCore.request": async (route: string) => {
        switch (route) {
          case "/settings/get":
            return JSON.stringify(mockSettings);
          case "/profiles/list":
            return JSON.stringify({ profiles: [], activeProfileId: null });
          case "/overrides/list":
            return JSON.stringify({ overrides: [] });
          case "/proxies/list":
            return JSON.stringify({ source: "config", proxies: {}, providers: {} });
          case "/rules/list":
            return JSON.stringify({ source: "config", rules: [], providers: {} });
          case "/traffic/alerts":
            return JSON.stringify({ alerts: [], unreadCount: 0 });
          case "/telemetry/snapshot":
            return JSON.stringify({
              up: 0,
              down: 0,
              upTotal: 0,
              downTotal: 0,
              memory: 0,
              activeConnections: 0,
              history: [],
              logs: [],
              trafficAlertCount: 0,
              latestAlertId: null,
            });
          case "/status":
            return JSON.stringify(statusState);
          case "/core/start":
            startCalls += 1;
            // Simulate Apple startVPNTunnel returning immediately while VPN is still connecting
            statusState = {
              ...statusState,
              running: true,
              controllerReachable: false,
              vpnStatus: "connecting",
              lastError: null,
            };
            return JSON.stringify(statusState);
          case "/core/stop":
            stopCalls += 1;
            // Simulate Apple stopVPNTunnel returning immediately while VPN is still disconnecting
            statusState = {
              ...statusState,
              running: true,
              controllerReachable: true,
              vpnStatus: "disconnecting",
            };
            return JSON.stringify(statusState);
          default:
            return JSON.stringify({ ok: true });
        }
      },
    };

    const app = await open("./App.tsx", {
      platform: "macos",
      width: 1200,
      height: 800,
      modules: { "stranger-native": mockNative },
    });

    await app.waitFor("Start Proxy");
    expect(app.enabled("id:dashboard-core-toggle")).toBe(true);
    expect(app.enabled("id:toolbar-core-toggle")).toBe(true);

    // 1. Click Start Proxy -> disabled immediately and stays disabled while vpnStatus="connecting"
    await app.press("id:dashboard-core-toggle");
    await app.waitUntil(() => !app.enabled("id:dashboard-core-toggle"));
    expect(app.enabled("id:dashboard-core-toggle")).toBe(false);
    expect(app.enabled("id:toolbar-core-toggle")).toBe(false);
    expect(app.shows("Starting…")).toBe(true);
    expect(app.shows("Starting Proxy")).toBe(true);
    await expect(app.press("id:dashboard-core-toggle")).rejects.toMatchObject({
      code: "ERR_NSH_TEST_DISABLED",
    });
    await expect(app.press("id:toolbar-core-toggle")).rejects.toMatchObject({
      code: "ERR_NSH_TEST_DISABLED",
    });
    expect(startCalls).toBe(1);

    // 2. Across polling ticks while still connecting -> buttons MUST stay disabled
    await app.wait(350);
    expect(app.enabled("id:dashboard-core-toggle")).toBe(false);
    expect(app.enabled("id:toolbar-core-toggle")).toBe(false);
    expect(app.shows("Starting…")).toBe(true);
    await expect(app.press("id:dashboard-core-toggle")).rejects.toMatchObject({
      code: "ERR_NSH_TEST_DISABLED",
    });
    expect(startCalls).toBe(1);

    // 3. PacketTunnel finishes booting -> vpnStatus="connected" -> buttons re-enable as Stop Proxy
    statusState = {
      ...statusState,
      running: true,
      controllerReachable: true,
      coreVersion: "1.19.35",
      vpnStatus: "connected",
    };
    await app.waitUntil(() => app.enabled("id:dashboard-core-toggle"), { timeout: 3000 });
    expect(app.enabled("id:toolbar-core-toggle")).toBe(true);
    await app.waitFor("Stop Proxy");

    // 4. Click Stop Proxy -> disabled immediately and stays disabled while vpnStatus="disconnecting"
    await app.press("id:dashboard-core-toggle");
    await app.waitUntil(() => !app.enabled("id:dashboard-core-toggle"));
    expect(app.enabled("id:dashboard-core-toggle")).toBe(false);
    expect(app.enabled("id:toolbar-core-toggle")).toBe(false);
    expect(app.shows("Stopping…")).toBe(true);
    expect(app.shows("Stopping Proxy")).toBe(true);
    await expect(app.press("id:dashboard-core-toggle")).rejects.toMatchObject({
      code: "ERR_NSH_TEST_DISABLED",
    });
    await expect(app.press("id:toolbar-core-toggle")).rejects.toMatchObject({
      code: "ERR_NSH_TEST_DISABLED",
    });
    expect(stopCalls).toBe(1);

    // 5. Across polling ticks while still disconnecting -> buttons MUST stay disabled
    await app.wait(350);
    expect(app.enabled("id:dashboard-core-toggle")).toBe(false);
    expect(app.enabled("id:toolbar-core-toggle")).toBe(false);
    expect(app.shows("Stopping…")).toBe(true);
    expect(stopCalls).toBe(1);

    // 6. PacketTunnel finishes tearing down -> vpnStatus="disconnected" -> buttons re-enable as Start Proxy
    statusState = {
      ...statusState,
      running: false,
      controllerReachable: false,
      coreVersion: null,
      vpnStatus: "disconnected",
    };
    await app.waitUntil(() => app.enabled("id:dashboard-core-toggle"), { timeout: 3000 });
    expect(app.enabled("id:toolbar-core-toggle")).toBe(true);
    await app.waitFor("Start Proxy");
  });

  test("mobile re-enables start button when async VPN start fails after connecting", async () => {
    let statusState = {
      running: false,
      controllerReachable: false,
      coreVersion: null as string | null,
      platform: "ios",
      vpnOnDemand: false,
      controllerUrl: "http://127.0.0.1:9090",
      mode: "rule",
      vpnStatus: "disconnected",
      dataDir: "/tmp/stranger",
      lastError: null as string | null,
    };

    const mockSettings = {
      controllerPort: 9090,
      controllerSecret: "",
      mixedPort: 7890,
      httpPort: 0,
      socksPort: 0,
      authentication: [],
      allowLan: false,
      ipv6: true,
      unifiedDelay: true,
      snifferEnabled: true,
      geoAutoUpdate: true,
      geoUpdateInterval: 168,
      geoxUrl: { mmdb: "", geoip: "", geosite: "", asn: "" },
      findProcessMode: "strict",
      tunExcludedRoutes: [],
      autoCloseConnections: true,
      startMinimized: false,
      closeToTray: true,
      dnsOverrideEnabled: false,
      outboundMode: "rule",
      logLevel: "info",
      logMaxEntries: 1000,
      logMaxDiskMb: 4,
      vpnOnDemand: false,
      theme: "system",
      language: "en",
      coreRepo: "meritozh/stranger-core",
      latencyTestUrl: "https://www.gstatic.com/generate_204",
    };

    let statusPollCount = 0;
    const mockNative = {
      "StrangerCore.platform": "ios",
      "StrangerCore.request": async (route: string) => {
        switch (route) {
          case "/settings/get":
            return JSON.stringify(mockSettings);
          case "/profiles/list":
            return JSON.stringify({ profiles: [], activeProfileId: null });
          case "/overrides/list":
            return JSON.stringify({ overrides: [] });
          case "/proxies/list":
            return JSON.stringify({ source: "config", proxies: {}, providers: {} });
          case "/rules/list":
            return JSON.stringify({ source: "config", rules: [], providers: {} });
          case "/traffic/alerts":
            return JSON.stringify({ alerts: [], unreadCount: 0 });
          case "/telemetry/snapshot":
            return JSON.stringify({
              up: 0,
              down: 0,
              upTotal: 0,
              downTotal: 0,
              memory: 0,
              activeConnections: 0,
              history: [],
              logs: [],
              trafficAlertCount: 0,
              latestAlertId: null,
            });
          case "/status":
            statusPollCount += 1;
            return JSON.stringify(statusState);
          case "/core/start":
            statusState = {
              ...statusState,
              running: true,
              controllerReachable: false,
              vpnStatus: "connecting",
              lastError: null,
            };
            return JSON.stringify(statusState);
          default:
            return JSON.stringify({ ok: true });
        }
      },
    };

    const app = await open("./App.tsx", {
      platform: "ios",
      modules: {
        "nsh/mobile": { isAvailable: false },
        "stranger-native": mockNative,
      },
    });

    await app.waitFor("Start Proxy");
    await app.press("id:dashboard-core-toggle");
    await app.waitUntil(() => !app.enabled("id:dashboard-core-toggle"));
    expect(app.enabled("id:toolbar-core-toggle")).toBe(false);
    expect(statusPollCount).toBeGreaterThanOrEqual(1);

    // Simulate PacketTunnel failing and dropping back to disconnected with lastError
    statusState = {
      ...statusState,
      running: false,
      controllerReachable: false,
      vpnStatus: "disconnected",
      lastError: "Tunnel boot failed",
    };

    await app.waitUntil(() => app.enabled("id:dashboard-core-toggle"), { timeout: 3000 });
    expect(app.enabled("id:toolbar-core-toggle")).toBe(true);
    await app.waitFor("Start Proxy");
    await app.waitFor("Tunnel boot failed");
  });

  test("long toast messages wrap across multiple lines inside toast bounds on mobile and desktop", async () => {
    const longError =
      "启动 PacketTunnel 扩展失败：无法解析合并后的配置文件 runtime.yaml 中的 proxy-providers 节点定义，请检查订阅链接返回内容或自定义 YAML 补丁语法是否正确（error code: 500, detail: invalid yaml mapping at line 142 column 18）";

    const mockSettings = {
      controllerPort: 9090,
      controllerSecret: "",
      mixedPort: 7890,
      httpPort: 0,
      socksPort: 0,
      authentication: [],
      allowLan: false,
      ipv6: true,
      unifiedDelay: true,
      snifferEnabled: true,
      geoAutoUpdate: true,
      geoUpdateInterval: 168,
      geoxUrl: { mmdb: "", geoip: "", geosite: "", asn: "" },
      findProcessMode: "strict",
      tunExcludedRoutes: [],
      autoCloseConnections: true,
      startMinimized: false,
      closeToTray: true,
      dnsOverrideEnabled: false,
      outboundMode: "rule",
      logLevel: "info",
      logMaxEntries: 1000,
      logMaxDiskMb: 4,
      vpnOnDemand: false,
      theme: "system",
      language: "zh",
      coreRepo: "meritozh/stranger-core",
      latencyTestUrl: "https://www.gstatic.com/generate_204",
    };

    const makeMock = (plat: "ios" | "macos") => ({
      "StrangerCore.platform": plat,
      "StrangerCore.request": async (route: string) => {
        switch (route) {
          case "/settings/get":
            return JSON.stringify(mockSettings);
          case "/profiles/list":
            return JSON.stringify({ profiles: [], activeProfileId: null });
          case "/overrides/list":
            return JSON.stringify({ overrides: [] });
          case "/proxies/list":
            return JSON.stringify({ source: "config", proxies: {}, providers: {} });
          case "/rules/list":
            return JSON.stringify({ source: "config", rules: [], providers: {} });
          case "/traffic/alerts":
            return JSON.stringify({ alerts: [], unreadCount: 0 });
          case "/telemetry/snapshot":
            return JSON.stringify({
              up: 0,
              down: 0,
              upTotal: 0,
              downTotal: 0,
              memory: 0,
              activeConnections: 0,
              history: [],
              logs: [],
              trafficAlertCount: 0,
              latestAlertId: null,
            });
          case "/status":
            return JSON.stringify({
              running: false,
              controllerReachable: false,
              coreVersion: null,
              platform: plat,
              vpnOnDemand: false,
              controllerUrl: "http://127.0.0.1:9090",
              mode: "rule",
              vpnStatus: "disconnected",
              dataDir: "/tmp/stranger",
              lastError: null,
            });
          case "/core/start":
            throw new Error(longError);
          default:
            return JSON.stringify({ ok: true });
        }
      },
    });

    // Mobile narrow viewport
    const mobile = await open("./App.tsx", {
      platform: "ios",
      width: 390,
      height: 844,
      modules: {
        "nsh/mobile": { isAvailable: false },
        "stranger-native": makeMock("ios"),
      },
    });
    await mobile.waitFor("启动代理");
    await mobile.press("id:dashboard-core-toggle");
    await mobile.waitFor("id:toast-pill");

    const mPill = mobile.layout("id:toast-pill")!;
    const mText = mobile.layout("id:toast-text")!;
    expect(mPill).not.toBeNull();
    expect(mText).not.toBeNull();
    expect(mPill.width).toBeLessThanOrEqual(390 - 32 + 1);
    expect(mText.x).toBeGreaterThanOrEqual(mPill.x);
    expect(mText.x + mText.width).toBeLessThanOrEqual(mPill.x + mPill.width + 1);
    // Wraps to more than 2 lines (no 2-line clamp truncation)
    expect(mText.height).toBeGreaterThan(40);
    expect(mPill.height).toBeGreaterThanOrEqual(mText.height);

    // Desktop viewport
    const desktop = await open("./App.tsx", {
      platform: "macos",
      width: 1200,
      height: 800,
      modules: {
        "stranger-native": makeMock("macos"),
      },
    });
    await desktop.waitFor("启动代理");
    await desktop.press("id:dashboard-core-toggle");
    await desktop.waitFor("id:toast-pill");

    const dPill = desktop.layout("id:toast-pill")!;
    const dText = desktop.layout("id:toast-text")!;
    expect(dPill).not.toBeNull();
    expect(dText).not.toBeNull();
    expect(dPill.width).toBeLessThanOrEqual(520 + 1);
    expect(dText.x).toBeGreaterThanOrEqual(dPill.x);
    expect(dText.x + dText.width).toBeLessThanOrEqual(dPill.x + dPill.width + 1);
    expect(dText.height).toBeGreaterThan(40);
    expect(dPill.height).toBeGreaterThanOrEqual(dText.height);
  });

  test("proxy node grid enforces equal width and height across heterogeneous nodes on desktop and mobile", async () => {
    const nodeNames = [
      "HK-01",
      "US Silicon Valley Premium IPLC Relay Node 02",
      "JP-03",
      "SG-04",
      "UK-05",
    ];

    const proxiesPayload = {
      source: "live",
      providers: {},
      proxies: {
        GLOBAL: { name: "GLOBAL", type: "Selector", now: "Proxy", all: ["Proxy"] },
        Proxy: { name: "Proxy", type: "Selector", now: "HK-01", all: nodeNames },
        "HK-01": { name: "HK-01", type: "VLESS", server: "hk.example.com", history: [{ delay: 32 }] },
        "US Silicon Valley Premium IPLC Relay Node 02": {
          name: "US Silicon Valley Premium IPLC Relay Node 02",
          type: "Trojan",
          server: "us-west-long-hostname.example.com",
          dialerProxy: "Relay-JP",
          history: [{ delay: 188 }],
        },
        "JP-03": { name: "JP-03", type: "Shadowsocks", server: "jp.example.com", history: [{ delay: 65 }] },
        "SG-04": { name: "SG-04", type: "VMess", server: "sg.example.com", history: [{ delay: 92 }] },
        "UK-05": { name: "UK-05", type: "Hysteria2", server: "uk.example.com", history: [{ delay: 240 }] },
      },
    };

    const mockSettings = {
      controllerPort: 9090,
      controllerSecret: "",
      mixedPort: 7890,
      httpPort: 0,
      socksPort: 0,
      authentication: [],
      allowLan: false,
      ipv6: true,
      unifiedDelay: true,
      snifferEnabled: true,
      geoAutoUpdate: true,
      geoUpdateInterval: 168,
      geoxUrl: { mmdb: "", geoip: "", geosite: "", asn: "" },
      findProcessMode: "strict",
      tunExcludedRoutes: [],
      autoCloseConnections: true,
      startMinimized: false,
      closeToTray: true,
      dnsOverrideEnabled: false,
      outboundMode: "rule",
      logLevel: "info",
      logMaxEntries: 1000,
      logMaxDiskMb: 4,
      vpnOnDemand: false,
      theme: "system",
      language: "en",
      coreRepo: "meritozh/stranger-core",
      latencyTestUrl: "https://www.gstatic.com/generate_204",
    };

    const makeMock = (plat: "ios" | "macos") => ({
      "StrangerCore.platform": plat,
      "StrangerCore.request": async (route: string) => {
        switch (route) {
          case "/settings/get":
            return JSON.stringify(mockSettings);
          case "/profiles/list":
            return JSON.stringify({ profiles: [], activeProfileId: null });
          case "/overrides/list":
            return JSON.stringify({ overrides: [] });
          case "/proxies/list":
            return JSON.stringify(proxiesPayload);
          case "/rules/list":
            return JSON.stringify({ source: "live", rules: [], providers: {} });
          case "/traffic/alerts":
            return JSON.stringify({ alerts: [], unreadCount: 0 });
          case "/telemetry/snapshot":
            return JSON.stringify({
              up: 0,
              down: 0,
              upTotal: 0,
              downTotal: 0,
              memory: 0,
              activeConnections: 0,
              history: [],
              logs: [],
              trafficAlertCount: 0,
              latestAlertId: null,
            });
          case "/status":
            return JSON.stringify({
              running: true,
              controllerReachable: true,
              coreVersion: "1.19.35",
              platform: plat,
              vpnOnDemand: false,
              controllerUrl: "http://127.0.0.1:9090",
              mode: "rule",
              vpnStatus: "connected",
              dataDir: "/tmp/stranger",
              lastError: null,
            });
          default:
            return JSON.stringify({ ok: true });
        }
      },
    });

    // Desktop grid check
    const desktop = await open("./App.tsx", {
      platform: "macos",
      width: 1200,
      height: 800,
      modules: { "stranger-native": makeMock("macos") },
    });
    await desktop.waitFor("Proxies");
    await desktop.press("Proxies");
    await desktop.waitFor("id:proxy-node-Proxy-HK-01");

    const desktopFrames = nodeNames.map((n) => desktop.layout(`id:proxy-node-Proxy-${n}`)!);
    for (const f of desktopFrames) {
      expect(f).not.toBeNull();
      expect(Math.abs(f.width - desktopFrames[0].width)).toBeLessThanOrEqual(1);
      expect(Math.abs(f.height - desktopFrames[0].height)).toBeLessThanOrEqual(1);
    }

    // Mobile grid check
    const mobile = await open("./App.tsx", {
      platform: "ios",
      width: 390,
      height: 844,
      modules: {
        "nsh/mobile": { isAvailable: false },
        "stranger-native": makeMock("ios"),
      },
    });
    await mobile.waitFor("Proxies");
    await mobile.press("Proxies");
    await mobile.waitFor("id:proxy-node-Proxy-HK-01");

    const mobileFrames = nodeNames.map((n) => mobile.layout(`id:proxy-node-Proxy-${n}`)!);
    for (const f of mobileFrames) {
      expect(f).not.toBeNull();
      expect(Math.abs(f.width - mobileFrames[0].width)).toBeLessThanOrEqual(1);
      expect(Math.abs(f.height - mobileFrames[0].height)).toBeLessThanOrEqual(1);
    }
  });

  test("desktop Connections, Traffic, and Config toolbars adapt cleanly without clipping or overlap at 840px and 1150px", async () => {
    const mockSettings = {
      controllerPort: 9090,
      controllerSecret: "",
      mixedPort: 7890,
      httpPort: 0,
      socksPort: 0,
      authentication: [],
      allowLan: false,
      ipv6: true,
      unifiedDelay: true,
      snifferEnabled: true,
      geoAutoUpdate: true,
      geoUpdateInterval: 168,
      geoxUrl: { mmdb: "", geoip: "", geosite: "", asn: "" },
      findProcessMode: "strict",
      tunExcludedRoutes: [],
      autoCloseConnections: true,
      startMinimized: false,
      closeToTray: true,
      dnsOverrideEnabled: false,
      outboundMode: "rule",
      logLevel: "info",
      logMaxEntries: 1000,
      logMaxDiskMb: 4,
      vpnOnDemand: false,
      theme: "system",
      language: "en",
      coreRepo: "meritozh/stranger-core",
      latencyTestUrl: "https://www.gstatic.com/generate_204",
    };

    const mockNative = {
      "StrangerCore.platform": "macos",
      "StrangerCore.request": async (route: string) => {
        switch (route) {
          case "/settings/get":
            return JSON.stringify(mockSettings);
          case "/profiles/list":
            return JSON.stringify({
              activeProfileId: "p1",
              profiles: [
                {
                  id: "p1",
                  name: "Remote Sub",
                  kind: "remote",
                  url: "https://example.com/sub",
                  updatedAt: Math.floor(Date.now() / 1000) - 60,
                  nodeCount: 74,
                  groupCount: 8,
                  ruleProviderCount: 0,
                  ruleCount: 658,
                  updateIntervalHours: 24,
                },
              ],
            });
          case "/overrides/list":
            return JSON.stringify({ overrides: [] });
          case "/proxies/list":
            return JSON.stringify({ source: "config", proxies: {}, providers: {} });
          case "/rules/list":
            return JSON.stringify({ source: "config", rules: [], providers: {} });
          case "/traffic/alerts":
            return JSON.stringify({ alerts: [], unreadCount: 0 });
          case "/stats/traffic":
            return JSON.stringify({
              rangeDays: 1,
              groupBy: "service",
              filter: "all",
              totalUpload: 0,
              totalDownload: 0,
              totalBytes: 0,
              totalConnections: 0,
              proxyBytes: 0,
              streamingBytes: 0,
              matchProxyBytes: 0,
              items: [],
            });
          case "/telemetry/snapshot":
            return JSON.stringify({
              up: 0,
              down: 0,
              upTotal: 0,
              downTotal: 0,
              memory: 0,
              activeConnections: 0,
              history: [],
              logs: [],
              trafficAlertCount: 0,
              latestAlertId: null,
            });
          case "/status":
            return JSON.stringify({
              running: false,
              controllerReachable: false,
              coreVersion: null,
              platform: "macos",
              vpnOnDemand: false,
              controllerUrl: "http://127.0.0.1:9090",
              mode: "rule",
              vpnStatus: "disconnected",
              dataDir: "/tmp/stranger",
              lastError: null,
            });
          default:
            return JSON.stringify({ ok: true });
        }
      },
    };

    for (const width of [840, 1150]) {
      const app = await open("./App.tsx", {
        platform: "macos",
        width,
        height: 680,
        modules: { "stranger-native": mockNative },
      });

      // 1. Connections toolbar
      await app.waitFor("Connections");
      await app.press("Connections");
      await app.waitFor("id:connections-toolbar");
      const connBar = app.layout("id:connections-toolbar")!;
      const facetHeader = app.layout("id:connections-facet-header")!;
      const pauseBtn = app.layout("id:connections-pause-btn")!;
      const closeBtn = app.layout("id:connections-close-all-btn")!;
      expect(pauseBtn.x + pauseBtn.width).toBeLessThanOrEqual(connBar.x + connBar.width + 1);
      expect(closeBtn.x + closeBtn.width).toBeLessThanOrEqual(connBar.x + connBar.width + 1);
      // Pause and Close All stay side by side on the same row
      expect(Math.abs(pauseBtn.y - closeBtn.y)).toBeLessThanOrEqual(2);
      // When single-line at 1150px, left facet header and right toolbar bottom borders align flush
      if (width >= 1150) {
        expect(Math.abs(facetHeader.y - connBar.y)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(facetHeader.height - connBar.height)).toBeLessThanOrEqual(0.5);
      }

      // 2. Traffic toolbar (no right-edge clipping, no overlap between filters & search/actions)
      await app.press("Traffic");
      await app.waitFor("id:traffic-toolbar");
      const trafficBar = app.layout("id:traffic-toolbar")!;
      const filtersRow = app.layout("id:traffic-filters-row")!;
      const actionsRow = app.layout("id:traffic-actions-row")!;
      const filterSeg = app.layout("id:traffic-filter-segment")!;
      const refreshBtn = app.layout("id:traffic-refresh-btn")!;
      const clearBtn = app.layout("id:traffic-clear-btn")!;
      expect(filterSeg.x + filterSeg.width).toBeLessThanOrEqual(trafficBar.x + trafficBar.width + 1);
      expect(refreshBtn.x + refreshBtn.width).toBeLessThanOrEqual(trafficBar.x + trafficBar.width + 1);
      expect(clearBtn.x + clearBtn.width).toBeLessThanOrEqual(trafficBar.x + trafficBar.width + 1);
      expect(actionsRow.y).toBeGreaterThanOrEqual(filtersRow.y + filtersRow.height - 1);

      // 3. Config toolbar (Preview Merged wraps inside toolbar card without clipping)
      await app.press("Config");
      await app.waitFor("id:config-toolbar");
      const configBar = app.layout("id:config-toolbar")!;
      const previewBtn = app.layout("id:config-preview-merged-btn")!;
      expect(previewBtn.x + previewBtn.width).toBeLessThanOrEqual(configBar.x + configBar.width + 1);
    }
  });
});