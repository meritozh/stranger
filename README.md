# Stranger

基于 **Native Shell (`nsh`) + Rust + Apple `NEPacketTunnelProvider` + `LibMihomo.xcframework`** 构建的 **macOS (Apple Silicon) & iPhone** 原生代理客户端。界面、交互与内核扩展架构全面参考 **Stash**，代理内核保持 **mihomo (Clash Meta)** 不变。

## 核心架构

- **双端统一 Network Extension**：macOS Apple Silicon 与 iPhone **共用同一套 `apple/PacketTunnel/PacketTunnelProvider.swift` + `LibMihomo.xcframework`**，无独立外部二进制、无 `chmod +sx` 提权，通过 App Group (`group.io.augite.stranger`) 共享运行配置。
- **Rust 原生桥接层（`ext/stranger-native`）**：`apple_bridge.swift` 纯 Swift 统一封装 macOS/iOS `NETunnelProviderManager`、配置与 Stash 风格覆写合并管线、`mihomo` REST/实时流遥测采集与网络工具箱诊断。
- **远端核心自动同步 CI**：[`meritozh/stranger-core`](https://github.com/meritozh/stranger-core) 每日定时检测 `MetaCubeX/mihomo` 新版本，自动编译并发布含 `macos-arm64` + `ios-arm64` + `ios-arm64-simulator` 三切片的 `LibMihomo.xcframework.zip`。

## 快速开始

```bash
# 1. 从 meritozh/stranger-core 拉取统一 LibMihomo.xcframework（仅写入项目内 apple/Frameworks/）
./scripts/fetch-core.sh

# 2. 编译 macOS + iOS 真机 + iOS 模拟器三端 PacketTunnel.appex 扩展，以及内置 macOS CLI
./scripts/build-extensions.sh
./scripts/build-cli.sh

# （可选）开发期直接从源码安装/卸载本地 stranger CLI（零残留）
./scripts/install-cli.sh
./scripts/uninstall-cli.sh

# 3. 检查与测试
nsh check
nsh test

# 4. 打包签名（启用真实 NEPacketTunnelProvider 需使用含 NetworkExtension 权限的证书与描述文件）
#    （使用 `apple-ship deploy --platform macos|ios` 时会自动通过 apple-ship.toml 执行对应平台的图标准备 hook）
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
