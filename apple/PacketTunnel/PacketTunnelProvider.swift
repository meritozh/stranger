import Foundation
import NetworkExtension
import os.log

#if canImport(LibMihomo)
import LibMihomo
#endif

final class PacketTunnelProvider: NEPacketTunnelProvider {
    private let logger = OSLog(subsystem: "io.augite.stranger.PacketTunnel", category: "tunnel")
    private var activeConfigPath: String = ""
    private var activeHomeDir: String = ""
    private var activeTunFd: Int = -1
    private var activeControllerAddr: String = "127.0.0.1:9090"
    private var activeControllerSecret: String = ""
    private var activeIpv6Enabled: Bool = true
    private var activeExcludedCidrs: [String] = []
    private var gcTimer: DispatchSourceTimer?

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

    private func verifyTunListenerActive() {
        let rawAddr = activeControllerAddr.trimmingCharacters(in: .whitespacesAndNewlines)
        let hostPort = rawAddr.isEmpty ? "127.0.0.1:9090" : rawAddr
        let urlStr = hostPort.hasPrefix("http://") || hostPort.hasPrefix("https://")
            ? "\(hostPort)/configs"
            : "http://\(hostPort)/configs"
        guard let url = URL(string: urlStr) else { return }

        var req = URLRequest(url: url)
        req.timeoutInterval = 2.0
        if !activeControllerSecret.isEmpty {
            req.setValue("Bearer \(activeControllerSecret)", forHTTPHeaderField: "Authorization")
        }

        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + .milliseconds(600)) { [weak self] in
            guard let self = self else { return }
            let task = URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
                guard let self = self,
                      let data = data,
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let tun = obj["tun"] as? [String: Any] else {
                    return
                }
                let enabled = (tun["enable"] as? Bool) ?? false
                if !enabled {
                    let msg = "mihomo TUN 监听未激活（tun.enable=false，fd=\(self.activeTunFd)），流量无法进入代理核心"
                    os_log("%{public}@", log: self.logger, type: .error, msg)
                    self.writeLastError(msg)
                }
            }
            task.resume()
        }
    }

    override func startTunnel(
        options: [String: NSObject]?,
        completionHandler: @escaping (Error?) -> Void
    ) {
        let appGroupId = resolveAppGroup(options: options)
        os_log("Starting Stranger PacketTunnel (appGroup=%{public}@)...", log: logger, type: .default, appGroupId)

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

            let fd = self.resolveTunnelFileDescriptor()
            self.activeTunFd = fd
            let ifName = self.tunnelInterfaceName(for: fd) ?? "unknown"
            os_log("Resolved utun fd=%d (if=%{public}@), home=%{public}@", log: self.logger, type: .default, fd, ifName, self.activeHomeDir)

            guard fd > 0 else {
                let msg = "无法获取 PacketTunnel utun 文件描述符 (fd=\(fd))，代理隧道无法接管流量"
                os_log("%{public}@", log: self.logger, type: .error, msg)
                self.writeLastError(msg)
                completionHandler(self.makeTunnelError(msg, code: 2))
                return
            }

            do {
                let yaml = try String(contentsOfFile: self.activeConfigPath, encoding: .utf8)
                let hints = self.parseRuntimeHints(from: yaml)
                if let addr = hints.controllerAddr, !addr.isEmpty {
                    self.activeControllerAddr = addr
                }
                if let sec = hints.secret {
                    self.activeControllerSecret = sec
                }
                try self.startCore(
                    homeDir: self.activeHomeDir,
                    yaml: yaml,
                    tunFd: fd,
                    controllerAddr: self.activeControllerAddr,
                    controllerSecret: self.activeControllerSecret
                )
                self.forceGC()
                DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + .seconds(2)) { [weak self] in
                    self?.forceGC()
                }
                self.startMemoryGuard()
                self.verifyTunListenerActive()
                completionHandler(nil)
            } catch {
                os_log("Failed to start mihomo core: %{public}@", log: self.logger, type: .error, error.localizedDescription)
                self.writeLastError("启动 mihomo 核心失败: \(error.localizedDescription)")
                completionHandler(error)
            }
        }
    }

    override func stopTunnel(
        with reason: NEProviderStopReason,
        completionHandler: @escaping () -> Void
    ) {
        os_log("Stopping Stranger PacketTunnel (reason=%ld)", log: logger, type: .info, reason.rawValue)
        gcTimer?.cancel()
        gcTimer = nil
        stopCore()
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
                    let refreshedFd = self.resolveTunnelFileDescriptor()
                    if refreshedFd >= 0 {
                        self.activeTunFd = refreshedFd
                    }
                    do {
                        try self.reloadCore(
                            yaml: yaml,
                            tunFd: self.activeTunFd,
                            controllerAddr: self.activeControllerAddr,
                            controllerSecret: self.activeControllerSecret
                        )
                        self.writeLastError(nil)
                        self.forceGC()
                        self.verifyTunListenerActive()
                        completionHandler?("{\"ok\":true}".data(using: .utf8))
                    } catch {
                        self.writeLastError("重载 mihomo 核心失败: \(error.localizedDescription)")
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
            forceGC()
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

    private func tunnelInterfaceName(for fd: Int) -> String? {
        guard fd > 0 else { return nil }
        var buf = [CChar](repeating: 0, count: Int(IFNAMSIZ))
        var len = socklen_t(buf.count)
        if getsockopt(Int32(fd), 2 /* SYSPROTO_CONTROL */, 2 /* UTUN_OPT_IFNAME */, &buf, &len) == 0 {
            let name = String(cString: buf)
            if !name.isEmpty {
                return name
            }
        }
        return nil
    }

    private func resolveTunnelFileDescriptor() -> Int {
        if let fd = self.packetFlow.value(forKeyPath: "socket.fileDescriptor") as? Int32, fd > 0 {
            return Int(fd)
        }
        for fd: Int32 in 0..<1024 {
            var buf = [CChar](repeating: 0, count: Int(IFNAMSIZ))
            var len = socklen_t(buf.count)
            if getsockopt(fd, 2 /* SYSPROTO_CONTROL */, 2 /* UTUN_OPT_IFNAME */, &buf, &len) == 0 {
                let name = String(cString: buf)
                if name.hasPrefix("utun") {
                    return Int(fd)
                }
            }
        }
        return -1
    }

    private func startMemoryGuard() {
        #if os(iOS)
        let interval: Int = 15
        #else
        let interval: Int = 120
        #endif
        let timer = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .utility))
        timer.schedule(deadline: .now() + .seconds(interval), repeating: .seconds(interval))
        timer.setEventHandler { [weak self] in
            self?.forceGC()
        }
        timer.resume()
        gcTimer = timer
    }

    private func startCore(
        homeDir: String,
        yaml: String,
        tunFd: Int,
        controllerAddr: String,
        controllerSecret: String
    ) throws {
        #if canImport(LibMihomo)
        var err: NSError?
        LibmihomoStart(homeDir, yaml, tunFd, controllerAddr, controllerSecret, &err)
        if let err = err {
            throw err
        }
        #else
        os_log("LibMihomo.xcframework not linked in this build", log: logger, type: .default)
        #endif
    }

    private func reloadCore(
        yaml: String,
        tunFd: Int,
        controllerAddr: String,
        controllerSecret: String
    ) throws {
        #if canImport(LibMihomo)
        var err: NSError?
        LibmihomoReload(yaml, tunFd, controllerAddr, controllerSecret, &err)
        if let err = err {
            throw err
        }
        #endif
    }

    private func stopCore() {
        #if canImport(LibMihomo)
        LibmihomoStop()
        #endif
    }

    private func forceGC() {
        #if canImport(LibMihomo)
        LibmihomoForceGC()
        #endif
    }

    private func trafficJSON() -> String {
        #if canImport(LibMihomo)
        return LibmihomoTrafficJSON()
        #else
        return "{}"
        #endif
    }

    private func coreVersion() -> String {
        #if canImport(LibMihomo)
        return LibmihomoVersion()
        #else
        return "stub"
        #endif
    }
}