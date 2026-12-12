import { effect, Scroll, signal, Text, View } from "nsh";
import { formatVpnStatus } from "../api/native";
import {
  appSettings,
  coreStatus,
  refreshStatusAndSettings,
  updateAppSettings,
} from "../store/appStore";
import type { ControllerMode, ThemeChoice, TunStack } from "../types";
import {
  ActionButton,
  Card,
  Divider,
  SectionHeader,
  SegmentedControl,
  StatusPill,
  TextField,
  ToggleRow,
} from "../ui";

export function SettingsScreen() {
  const mixedPortText = signal(String(appSettings().mixedPort));
  const ctrlHostText = signal(appSettings().controllerHost);
  const ctrlPortText = signal(String(appSettings().controllerPort));
  const ctrlSecretText = signal(appSettings().controllerSecret);
  const testUrlText = signal(appSettings().latencyTestUrl);
  const coreRepoText = signal(appSettings().coreRepo);

  effect(() => {
    const s = appSettings();
    mixedPortText.set(String(s.mixedPort));
    ctrlHostText.set(s.controllerHost);
    ctrlPortText.set(String(s.controllerPort));
    ctrlSecretText.set(s.controllerSecret);
    testUrlText.set(s.latencyTestUrl);
    coreRepoText.set(s.coreRepo);
  });

  const saveNetworkFields = () => {
    const mixedPort = Number.parseInt(mixedPortText(), 10) || 7890;
    const controllerPort = Number.parseInt(ctrlPortText(), 10) || 9090;
    void updateAppSettings({
      mixedPort,
      controllerHost: ctrlHostText().trim() || "127.0.0.1",
      controllerPort,
      controllerSecret: ctrlSecretText(),
      latencyTestUrl: testUrlText().trim() || "https://www.gstatic.com/generate_204",
      coreRepo: coreRepoText().trim() || "meritozh/stranger-core",
    });
  };

  return (
    <Scroll class="flex-1" contentClass="px-6 pt-2 pb-10 gap-4">
      {/* Core & Controller */}
      <Card class="gap-3">
        <SectionHeader
          title="代理核心与控制器"
          subtitle="内核以 LibMihomo.xcframework 内置在 PacketTunnel 扩展中，同时支持远程控制器模式"
          right={
            <StatusPill
              label={
                coreStatus().coreVersion
                  ? `v${(coreStatus().coreVersion ?? "").replace(/^v/, "")}`
                  : formatVpnStatus(coreStatus().vpnStatus)
              }
              tone={coreStatus().controllerReachable ? "success" : "neutral"}
            />
          }
        />

        <View class="gap-1.5">
          <Text class="text-xs font-medium text-muted-foreground">运行模式</Text>
          <SegmentedControl<ControllerMode>
            options={[
              { value: "local", label: "本机 PacketTunnel 扩展" },
              { value: "remote", label: "远程控制器 (LAN / Remote)" },
            ]}
            value={() => appSettings().controllerMode}
            onChange={(m) => void updateAppSettings({ controllerMode: m })}
          />
        </View>

        <View class="flex-row flex-wrap gap-3">
          <TextField
            label="控制器主机"
            value={ctrlHostText()}
            onChange={(v) => ctrlHostText.set(v)}
            placeholder="127.0.0.1"
            class="flex-1 min-w-[200px]"
          />
          <TextField
            label="控制器端口"
            value={ctrlPortText()}
            onChange={(v) => ctrlPortText.set(v)}
            placeholder="9090"
            class="flex-1 min-w-[200px]"
          />
        </View>

        <TextField
          label="Controller Secret（可选）"
          value={ctrlSecretText()}
          onChange={(v) => ctrlSecretText.set(v)}
          placeholder="留空表示无密钥"
          masked
        />

        <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1">
          <Text class="text-xs font-medium text-foreground">App Group 共享配置目录</Text>
          <Text class="text-[11px] text-muted-foreground">
            {coreStatus().dataDir || "group.io.augite.stranger"}
          </Text>
        </View>
      </Card>

      {/* TUN & Proxy Network Options */}
      <Card class="gap-3">
        <SectionHeader
          title="代理端口与 TUN 参数"
          subtitle="修改后立即同步至 PacketTunnel 扩展与运行配置"
        />

        <View class="flex-row flex-wrap gap-3">
          <TextField
            label="Mixed 端口 (HTTP + SOCKS5)"
            value={mixedPortText()}
            onChange={(v) => mixedPortText.set(v)}
            placeholder="7890"
            class="flex-1 min-w-[200px]"
          />
          <TextField
            label="核心 CI 仓库 (GitHub)"
            value={coreRepoText()}
            onChange={(v) => coreRepoText.set(v)}
            placeholder="meritozh/stranger-core"
            class="flex-1 min-w-[200px]"
          />
        </View>

        <TextField
          label="延迟测速地址"
          value={testUrlText()}
          onChange={(v) => testUrlText.set(v)}
          placeholder="https://www.gstatic.com/generate_204"
        />

        <View class="gap-1.5">
          <Text class="text-xs font-medium text-muted-foreground">TUN 协议栈 (Stack)</Text>
          <SegmentedControl<TunStack>
            options={[
              { value: "gvisor", label: "gVisor (推荐)" },
              { value: "mixed", label: "Mixed" },
              { value: "system", label: "System" },
            ]}
            value={() => appSettings().tunStack}
            onChange={(v) => void updateAppSettings({ tunStack: v })}
          />
        </View>

        <View>
          <ToggleRow
            title="按需连接 (VPN On Demand)"
            description="网络切换时由系统自动重连 PacketTunnel 隧道"
            checked={appSettings().vpnOnDemand}
            onChange={(v) => void updateAppSettings({ vpnOnDemand: v })}
          />
          <Divider />
          <ToggleRow
            title="允许局域网设备连接 (Allow LAN)"
            description="开启后同局域网设备可通过本机 IP + 端口共享代理"
            checked={appSettings().allowLan}
            onChange={(v) => void updateAppSettings({ allowLan: v })}
          />
          <Divider />
          <ToggleRow
            title="IPv6 支持"
            description="允许内核处理与转发 IPv6 流量及 AAAA 解析"
            checked={appSettings().ipv6}
            onChange={(v) => void updateAppSettings({ ipv6: v })}
          />
        </View>

        <View class="flex-row justify-end gap-2">
          <ActionButton
            label="刷新状态"
            icon="refresh"
            size="sm"
            onPress={() => void refreshStatusAndSettings()}
          />
          <ActionButton
            label="保存网络参数"
            variant="primary"
            size="sm"
            onPress={saveNetworkFields}
          />
        </View>
      </Card>

      {/* Appearance & About */}
      <Card class="gap-3">
        <SectionHeader title="外观与关于" />
        <View class="gap-1.5">
          <Text class="text-xs font-medium text-muted-foreground">主题外观</Text>
          <SegmentedControl<ThemeChoice>
            options={[
              { value: "system", label: "跟随系统" },
              { value: "light", label: "浅色模式" },
              { value: "dark", label: "深色模式" },
            ]}
            value={() => appSettings().theme}
            onChange={(v) => void updateAppSettings({ theme: v })}
          />
        </View>
        <View class="rounded-(--radius) border border-border bg-surface-elevated p-3 gap-1">
          <Text class="text-xs font-semibold text-foreground">
            Stranger v1.0.0 · Native Shell (nsh) + LibMihomo.xcframework
          </Text>
          <Text class="text-[11px] text-muted-foreground">
            macOS Apple Silicon & iPhone 统一 NEPacketTunnelProvider 架构 · 核心自动化同步仓库：github.com/{appSettings().coreRepo}
          </Text>
        </View>
      </Card>
    </Scroll>
  );
}