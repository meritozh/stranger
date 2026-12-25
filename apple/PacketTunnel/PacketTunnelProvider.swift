import Foundation
import NetworkExtension
import os.log

#if canImport(LibMeow)
import LibMeow
#endif

private final class PacketWriterBox {
    weak var flow: NEPacketTunnelFlow?

    init(flow: NEPacketTunnelFlow) {
        self.flow = flow
    }

    func write(packet: Data, proto: NSNumber) {
        flow?.writePackets([packet], withProtocols: [proto])
    }
}

private func strangerWritePacketCallback(
    ctx: UnsafeMutableRawPointer?,
    data: UnsafePointer<UInt8>?,
    len: Int
) {
    guard let ctx = ctx, let data = data, len > 0 else { return }
    let box = Unmanaged<PacketWriterBox>.fromOpaque(ctx).takeUnretainedValue()
    let version = data.pointee >> 4
    let proto: NSNumber = (version == 6) ? NSNumber(value: AF_INET6) : NSNumber(value: AF_INET)
    let packet = Data(bytes: data, count: len)
    box.write(packet: packet, proto: proto)
}

final class PacketTunnelProvider: NEPacketTunnelProvider {
    private let logger = OSLog(subsystem: "io.augite.stranger.PacketTunnel", category: "tunnel")
    private var activeConfigPath: String = ""
    private var activeHomeDir: String = ""
    private var activeControllerAddr: String = "127.0.0.1:9090"
    private var activeControllerSecret: String = ""
    private var activeIpv6Enabled: Bool = true
    private var activeExcludedCidrs: [String] = []
    private var isPacketLoopActive: Bool = false
    private var retainedWriterCtx: UnsafeMutableRawPointer?

    private func resolveAppGroup(options: [String: NSObject]?) -> String {
        if let g = options?["appGroup"] as? String, !g.isEmpty {
            return g
        }
        if let proto = protocolConfiguration as? NETunnelProviderProtocol,
           let g = proto.providerConfiguration?["appGroup"] as? String,
           !g.isEmpty {
            return g
        }
        if let g = Bundle.main.object(forInfoDictionaryKey: "StrangerAppGroup") as? String,
           !g.isEmpty {
            return g
        }
        return "group.io.augite.stranger"
    }

    private func lastErrorFileURL() -> URL {
        URL(fileURLWithPath: activeHomeDir, isDirectory: true)
            .appendingPathComponent("tunnel_last_error.txt")
    }

    private func writeLastError(_ message: String?) {
        guard !activeHomeDir.isEmpty else { return }
        let url = lastErrorFileURL()
        if let msg = message, !msg.isEmpty {
            try? msg.write(to: url, atomically: true, encoding: .utf8)
        } else {
            try? FileManager.default.removeItem(at: url)
        }
    }

    private func makeTunnelError(_ message: String, code: Int = 1) -> NSError {
        NSError(
            domain: "io.augite.stranger.PacketTunnel",
            code: code,
            userInfo: [NSLocalizedDescriptionKey: message]
        )
    }

    private func verifyCoreActive() {
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + .milliseconds(600)) { [weak self] in
            guard let self = self else { return }
            #if canImport(LibMeow)
            if stranger_core_is_running() == 0 {
                let msg = "meow-rs 核心或 lwIP TUN 栈未激活，流量无法进入代理核心"
                os_log("%{public}@", log: self.logger, type: .error, msg)
                self.writeLastError(msg)
            }
            #endif
        }
    }

    private func startPacketReadLoop() {
        packetFlow.readPackets { [weak self] packets, _ in
            guard let self = self, self.isPacketLoopActive else { return }
            #if canImport(LibMeow)
            for pkt in packets {
                pkt.withUnsafeBytes { raw in
                    if let base = raw.baseAddress?.assumingMemoryBound(to: UInt8.self), raw.count > 0 {
                        _ = stranger_core_tun_ingest(base, raw.count)
                    }
                }
            }
            #endif
            self.startPacketReadLoop()
        }
    }

    private func releaseWriterContext() {
        if let ptr = retainedWriterCtx {
            retainedWriterCtx = nil
            Unmanaged<PacketWriterBox>.fromOpaque(ptr).release()
        }
    }

    override func startTunnel(
        options: [String: NSObject]?,
        completionHandler: @escaping (Error?) -> Void
    ) {
        let appGroupId = resolveAppGroup(options: options)
        os_log("Starting Stranger PacketTunnel (meow-rs, appGroup=%{public}@)...", log: logger, type: .default, appGroupId)

        let groupURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupId
        )
        let homeURL = (groupURL ?? FileManager.default.temporaryDirectory)
            .appendingPathComponent("Stranger", isDirectory: true)
        try? FileManager.default.createDirectory(at: homeURL, withIntermediateDirectories: true)
        activeHomeDir = homeURL.path
        writeLastError(nil)

        if let optPath = options?["configPath"] as? String, !optPath.isEmpty {
            activeConfigPath = optPath
        } else if let proto = protocolConfiguration as? NETunnelProviderProtocol,
                  let cfgPath = proto.providerConfiguration?["configPath"] as? String,
                  !cfgPath.isEmpty {
            activeConfigPath = cfgPath
        } else {
            activeConfigPath = homeURL.appendingPathComponent("runtime.yaml").path
        }

        let protoConfig = (protocolConfiguration as? NETunnelProviderProtocol)?.providerConfiguration
        let optCtrlAddr = (options?["controllerAddr"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let protoCtrlAddr = (protoConfig?["controllerAddr"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let optSecret = options?["controllerSecret"] as? String
        let protoSecret = protoConfig?["controllerSecret"] as? String
        let optIpv6 = (options?["ipv6Enabled"] as? NSNumber)?.boolValue
        let protoIpv6 = (protoConfig?["ipv6Enabled"] as? NSNumber)?.boolValue

        let initialYaml = try? String(contentsOfFile: activeConfigPath, encoding: .utf8)
        let initialHints = initialYaml.map { parseRuntimeHints(from: $0) }

        if let hintAddr = initialHints?.controllerAddr, !hintAddr.isEmpty {
            activeControllerAddr = hintAddr
        } else if let optCtrlAddr = optCtrlAddr, !optCtrlAddr.isEmpty {
            activeControllerAddr = optCtrlAddr
        } else if let protoCtrlAddr = protoCtrlAddr, !protoCtrlAddr.isEmpty {
            activeControllerAddr = protoCtrlAddr
        } else {
            activeControllerAddr = "127.0.0.1:9090"
        }

        activeControllerSecret = initialHints?.secret ?? optSecret ?? protoSecret ?? ""
        activeIpv6Enabled = initialHints?.ipv6 ?? optIpv6 ?? protoIpv6 ?? true
        activeExcludedCidrs = initialHints?.excludedCidrs ?? []

        let settings = buildNetworkSettings(ipv6Enabled: activeIpv6Enabled, extraExcludedCidrs: activeExcludedCidrs)
        setTunnelNetworkSettings(settings) { [weak self] error in
            guard let self = self else { return }
            if let error = error {
                os_log("Failed to apply tunnel network settings: %{public}@", log: self.logger, type: .error, error.localizedDescription)
                self.writeLastError("应用系统隧道网络配置失败: \(error.localizedDescription)")
                completionHandler(error)
                return
            }

            do {
                if let yaml = try? String(contentsOfFile: self.activeConfigPath, encoding: .utf8) {
                    let hints = self.parseRuntimeHints(from: yaml)
                    if let addr = hints.controllerAddr, !addr.isEmpty {
                        self.activeControllerAddr = addr
                    }
                    if let sec = hints.secret {
                        self.activeControllerSecret = sec
                    }
                }
                try self.startCore(
                    homeDir: self.activeHomeDir,
                    configPath: self.activeConfigPath,
                    controllerAddr: self.activeControllerAddr,
                    controllerSecret: self.activeControllerSecret
                )
                self.isPacketLoopActive = true
                self.startPacketReadLoop()
                self.verifyCoreActive()
                completionHandler(nil)
            } catch {
                os_log("Failed to start meow-rs core: %{public}@", log: self.logger, type: .error, error.localizedDescription)
                self.writeLastError("启动 meow-rs 核心失败: \(error.localizedDescription)")
                completionHandler(error)
            }
        }
    }

    override func stopTunnel(
        with reason: NEProviderStopReason,
        completionHandler: @escaping () -> Void
    ) {
        os_log("Stopping Stranger PacketTunnel (reason=%ld)", log: logger, type: .info, reason.rawValue)
        isPacketLoopActive = false
        stopCore()
        releaseWriterContext()
        completionHandler()
    }

    override func handleAppMessage(
        _ messageData: Data,
        completionHandler: ((Data?) -> Void)?
    ) {
        let cmd = String(data: messageData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        switch cmd {
        case "reload":
            do {
                let yaml = try String(contentsOfFile: activeConfigPath, encoding: .utf8)
                let hints = parseRuntimeHints(from: yaml)
                if let addr = hints.controllerAddr, !addr.isEmpty {
                    activeControllerAddr = addr
                }
                activeControllerSecret = hints.secret ?? ""
                let nextIpv6 = hints.ipv6 ?? activeIpv6Enabled
                let nextExcluded = hints.excludedCidrs
                let networkSettingsChanged = (nextIpv6 != activeIpv6Enabled) || (nextExcluded != activeExcludedCidrs)

                let finishReload = { [weak self] in
                    guard let self = self else {
                        completionHandler?("{\"ok\":false,\"error\":\"tunnel released\"}".data(using: .utf8))
                        return
                    }
                    do {
                        try self.reloadCore(
                            configPath: self.activeConfigPath,
                            controllerAddr: self.activeControllerAddr,
                            controllerSecret: self.activeControllerSecret
                        )
                        self.writeLastError(nil)
                        self.verifyCoreActive()
                        completionHandler?("{\"ok\":true}".data(using: .utf8))
                    } catch {
                        self.writeLastError("重载 meow-rs 核心失败: \(error.localizedDescription)")
                        let msg = "{\"ok\":false,\"error\":\"\(error.localizedDescription)\"}"
                        completionHandler?(msg.data(using: .utf8))
                    }
                }

                if networkSettingsChanged {
                    let settings = buildNetworkSettings(ipv6Enabled: nextIpv6, extraExcludedCidrs: nextExcluded)
                    setTunnelNetworkSettings(settings) { [weak self] error in
                        guard let self = self else {
                            completionHandler?("{\"ok\":false,\"error\":\"tunnel released\"}".data(using: .utf8))
                            return
                        }
                        if let error = error {
                            os_log("Failed to reapply tunnel network settings on reload: %{public}@", log: self.logger, type: .error, error.localizedDescription)
                            let msg = "{\"ok\":false,\"error\":\"\(error.localizedDescription)\"}"
                            completionHandler?(msg.data(using: .utf8))
                            return
                        }
                        self.activeIpv6Enabled = nextIpv6
                        self.activeExcludedCidrs = nextExcluded
                        finishReload()
                    }
                } else {
                    finishReload()
                }
            } catch {
                let msg = "{\"ok\":false,\"error\":\"\(error.localizedDescription)\"}"
                completionHandler?(msg.data(using: .utf8))
            }
        case "gc":
            // Rust core has no stop-the-world GC; retain message handler for compatibility.
            completionHandler?("{\"ok\":true}".data(using: .utf8))
        case "traffic":
            completionHandler?(trafficJSON().data(using: .utf8))
        default:
            completionHandler?("{\"ok\":true,\"version\":\"\(coreVersion())\"}".data(using: .utf8))
        }
    }

    private func unquoteYamlScalar(_ raw: String) -> String {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.count >= 2 && ((s.hasPrefix("\"") && s.hasSuffix("\"")) || (s.hasPrefix("'") && s.hasSuffix("'"))) {
            return String(s.dropFirst().dropLast()).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return s
    }

    private func parseRuntimeHints(from yaml: String) -> (controllerAddr: String?, secret: String?, ipv6: Bool?, excludedCidrs: [String]) {
        var controllerAddr: String?
        var secret: String?
        var ipv6: Bool?
        var excludedCidrs: [String] = []
        var inTun = false
        var inExcludeList = false

        for rawLine in yaml.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline) {
            let line = String(rawLine)
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty || trimmed.hasPrefix("#") {
                continue
            }

            let isTopLevel = !line.hasPrefix(" ") && !line.hasPrefix("\t")
            if isTopLevel {
                inTun = (trimmed == "tun:" || trimmed.hasPrefix("tun:"))
                inExcludeList = false
                if trimmed.hasPrefix("external-controller:") {
                    let val = unquoteYamlScalar(String(trimmed.dropFirst("external-controller:".count)))
                    if !val.isEmpty {
                        controllerAddr = val
                    }
                } else if trimmed.hasPrefix("secret:") {
                    secret = unquoteYamlScalar(String(trimmed.dropFirst("secret:".count)))
                } else if trimmed.hasPrefix("ipv6:") {
                    let val = unquoteYamlScalar(String(trimmed.dropFirst("ipv6:".count))).lowercased()
                    if val == "true" || val == "yes" || val == "1" {
                        ipv6 = true
                    } else if val == "false" || val == "no" || val == "0" {
                        ipv6 = false
                    }
                }
                continue
            }

            if inTun {
                if trimmed.hasPrefix("route-exclude-address:") {
                    let rest = trimmed.dropFirst("route-exclude-address:".count).trimmingCharacters(in: .whitespaces)
                    if rest.hasPrefix("[") && rest.hasSuffix("]") {
                        let inner = rest.dropFirst().dropLast()
                        for part in inner.split(separator: ",") {
                            let c = unquoteYamlScalar(String(part))
                            if !c.isEmpty { excludedCidrs.append(c) }
                        }
                        inExcludeList = false
                    } else {
                        inExcludeList = true
                    }
                } else if inExcludeList {
                    if trimmed.hasPrefix("-") {
                        let c = unquoteYamlScalar(String(trimmed.dropFirst()))
                        if !c.isEmpty { excludedCidrs.append(c) }
                    } else {
                        inExcludeList = false
                    }
                }
            }
        }
        return (controllerAddr, secret, ipv6, excludedCidrs)
    }

    private func ipv4RouteFromCidr(_ cidr: String) -> NEIPv4Route? {
        let parts = cidr.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: "/")
        guard parts.count == 2,
              let prefixLen = Int(parts[1]),
              prefixLen >= 0 && prefixLen <= 32 else {
            return nil
        }
        let ipStr = String(parts[0])
        var addr = in_addr()
        guard inet_pton(AF_INET, ipStr, &addr) == 1 else {
            return nil
        }
        let maskHost: UInt32 = prefixLen == 0 ? 0 : (~UInt32(0) << UInt32(32 - prefixLen))
        let maskStr = "\((maskHost >> 24) & 0xff).\((maskHost >> 16) & 0xff).\((maskHost >> 8) & 0xff).\(maskHost & 0xff)"
        return NEIPv4Route(destinationAddress: ipStr, subnetMask: maskStr)
    }

    private func buildNetworkSettings(ipv6Enabled: Bool, extraExcludedCidrs: [String]) -> NEPacketTunnelNetworkSettings {
        let settings = NEPacketTunnelNetworkSettings(tunnelRemoteAddress: "127.0.0.1")
        #if os(iOS)
        settings.mtu = 4064
        #else
        settings.mtu = 9000
        #endif

        let ipv4 = NEIPv4Settings(addresses: ["198.18.0.1"], subnetMasks: ["255.255.255.252"])
        ipv4.includedRoutes = [NEIPv4Route.default()]
        var excluded: [NEIPv4Route] = [
            NEIPv4Route(destinationAddress: "10.0.0.0", subnetMask: "255.0.0.0"),
            NEIPv4Route(destinationAddress: "127.0.0.0", subnetMask: "255.0.0.0"),
            NEIPv4Route(destinationAddress: "169.254.0.0", subnetMask: "255.255.0.0"),
            NEIPv4Route(destinationAddress: "172.16.0.0", subnetMask: "255.240.0.0"),
            NEIPv4Route(destinationAddress: "192.168.0.0", subnetMask: "255.255.0.0"),
        ]
        for cidr in extraExcludedCidrs {
            if let r = ipv4RouteFromCidr(cidr) {
                excluded.append(r)
            }
        }
        ipv4.excludedRoutes = excluded
        settings.ipv4Settings = ipv4

        if ipv6Enabled {
            let ipv6 = NEIPv6Settings(addresses: ["fdfe:dcba:9876::1"], networkPrefixLengths: [126])
            ipv6.includedRoutes = [NEIPv6Route.default()]
            ipv6.excludedRoutes = [
                NEIPv6Route(destinationAddress: "::1", networkPrefixLength: 128),
                NEIPv6Route(destinationAddress: "fc00::", networkPrefixLength: 7),
                NEIPv6Route(destinationAddress: "fe80::", networkPrefixLength: 10),
            ]
            settings.ipv6Settings = ipv6
        }

        let dns = NEDNSSettings(servers: ["198.18.0.2"])
        dns.matchDomains = [""]
        dns.matchDomainsNoSearch = true
        settings.dnsSettings = dns

        return settings
    }

    private func startCore(
        homeDir: String,
        configPath: String,
        controllerAddr: String,
        controllerSecret: String
    ) throws {
        #if canImport(LibMeow)
        releaseWriterContext()
        let box = PacketWriterBox(flow: packetFlow)
        let ctx = Unmanaged.passRetained(box).toOpaque()
        retainedWriterCtx = ctx

        var errBuf = [CChar](repeating: 0, count: 1024)
        let rc = homeDir.withCString { cHome in
            configPath.withCString { cCfg in
                controllerAddr.withCString { cCtrl in
                    controllerSecret.withCString { cSec in
                        stranger_core_start(
                            cHome,
                            cCfg,
                            cCtrl,
                            cSec,
                            ctx,
                            strangerWritePacketCallback,
                            &errBuf,
                            errBuf.count
                        )
                    }
                }
            }
        }
        if rc != 0 {
            releaseWriterContext()
            let errMsg = String(cString: errBuf)
            throw makeTunnelError(errMsg.isEmpty ? "stranger_core_start failed (code=\(rc))" : errMsg, code: Int(rc))
        }
        #else
        os_log("LibMeow.xcframework not linked in this build", log: logger, type: .default)
        #endif
    }

    private func reloadCore(
        configPath: String,
        controllerAddr: String,
        controllerSecret: String
    ) throws {
        #if canImport(LibMeow)
        var errBuf = [CChar](repeating: 0, count: 1024)
        let rc = configPath.withCString { cCfg in
            controllerAddr.withCString { cCtrl in
                controllerSecret.withCString { cSec in
                    stranger_core_reload(cCfg, cCtrl, cSec, &errBuf, errBuf.count)
                }
            }
        }
        if rc != 0 {
            let errMsg = String(cString: errBuf)
            throw makeTunnelError(errMsg.isEmpty ? "stranger_core_reload failed (code=\(rc))" : errMsg, code: Int(rc))
        }
        #endif
    }

    private func stopCore() {
        #if canImport(LibMeow)
        stranger_core_stop()
        #endif
    }

    private func trafficJSON() -> String {
        #if canImport(LibMeow)
        var buf = [CChar](repeating: 0, count: 512)
        let n = stranger_core_traffic_json(&buf, buf.count)
        if n > 0 {
            return String(cString: buf)
        }
        return "{}"
        #else
        return "{}"
        #endif
    }

    private func coreVersion() -> String {
        #if canImport(LibMeow)
        var buf = [CChar](repeating: 0, count: 128)
        let n = stranger_core_version(&buf, buf.count)
        if n > 0 {
            return String(cString: buf)
        }
        return "unknown"
        #else
        return "stub"
        #endif
    }
}
