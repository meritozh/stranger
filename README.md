# Stranger

基于 **Native Shell (`nsh`) + Rust + Apple `NEPacketTunnelProvider` + 内置 `meow-rs` Rust 代理核心 (`LibMeow.xcframework`)** 构建的 **macOS (Apple Silicon) & iPhone** 原生代理客户端。界面、交互与内核扩展架构全面参考 **Stash**，完全移除 Go 与外部核心仓库依赖，完整兼容 Clash / mihomo YAML 订阅、规则集与 Controller REST API。

## 核心架构

- **双端统一纯 Rust 代理核心（`apple/stranger-core`）**：在仓库内直接编译嵌入 **`meow-rs` (`v0.33.3`) + 单所有权无锁 `meow-lwip` 用户态协议栈**，产出包含 `macos-arm64` + `ios-arm64` + `ios-arm64-simulator` 三切片的静态库 `LibMeow.xcframework`，无需 Go 工具链与远端 `stranger-core` 仓库。
- **双端统一 Network Extension**：macOS Apple Silicon 与 iPhone **共用同一套 `apple/PacketTunnel/PacketTunnelProvider.swift` + `LibMeow.xcframework`**，通过官方 `NEPacketTunnelFlow.readPackets/writePackets` 与内置 `meow-rs` 交互，无私有 KVO fd hack、无 `chmod +sx` 提权，通过 App Group (`group.io.augite.stranger`) 共享运行配置。
- **Rust 原生桥接层（`ext/stranger-native`）**：`apple_bridge.swift` 纯 Swift 统一封装 macOS/iOS `NETunnelProviderManager`、配置与 Stash 风格覆写合并管线、Controller REST/实时流遥测采集与网络工具箱诊断。

## 快速开始

```bash
# 1. 编译内置 Rust meow-rs 核心（macos-arm64 + ios-arm64 + ios-arm64-simulator -> apple/Frameworks/LibMeow.xcframework）
./scripts/build-core.sh

# 2. 编译 macOS + iOS 真机 + iOS 模拟器三端 PacketTunnel.appex 扩展
./scripts/build-extensions.sh

# （可选）将 /Applications/Stranger.app 的内置 CLI 链接到 PATH（也可在设置页一键安装/卸载）
./scripts/install-cli.sh
./scripts/uninstall-cli.sh

# 3. 检查与测试
nsh check
nsh test

# 4. 打包签名（启用真实 NEPacketTunnelProvider 需使用含 NetworkExtension 权限的证书与描述文件）
#    （使用 `shipit ship --platform macos|ios --channel development --install` 时会自动通过 shipit.toml 执行 build-core.sh / build-extensions.sh 与图标 hook）
./scripts/prepare-icon.sh macos
nsh package --target macos --arch arm64 \
  --sign "Apple Development: Your Name (TEAMID)" \
  --profile StrangerMac.provisionprofile \
  --profile StrangerMacTunnel.provisionprofile

./scripts/prepare-icon.sh ios
nsh package --target ios \
  --sign "Apple Development: Your Name (TEAMID)" \
  --profile StrangerIOS.mobileprovision \
  --profile StrangerIOSTunnel.mobileprovision
```
