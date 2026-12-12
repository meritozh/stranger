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

    override func startTunnel(
        options: [String: NSObject]?,
        completionHandler: @escaping (Error?) -> Void
    ) {
        let appGroupId = resolveAppGroup(options: options)
        os_log("Starting Stranger PacketTunnel (appGroup=%{public}@)...", log: logger, type: .info, appGroupId)

        let groupURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupId
        )
        let homeURL = (groupURL ?? FileManager.default.temporaryDirectory)
            .appendingPathComponent("Stranger", isDirectory: true)
        try? FileManager.default.createDirectory(at: homeURL, withIntermediateDirectories: true)
        activeHomeDir = homeURL.path

        if let optPath = options?["configPath"] as? String, !optPath.isEmpty {
            activeConfigPath = optPath
        } else if let proto = protocolConfiguration as? NETunnelProviderProtocol,
                  let cfgPath = proto.providerConfiguration?["configPath"] as? String,
                  !cfgPath.isEmpty {
            activeConfigPath = cfgPath
        } else {
            activeConfigPath = homeURL.appendingPathComponent("runtime.yaml").path
        }

        let settings = buildNetworkSettings()
        setTunnelNetworkSettings(settings) { [weak self] error in
            guard let self = self else { return }
            if let error = error {
                os_log("Failed to apply tunnel network settings: %{public}@", log: self.logger, type: .error, error.localizedDescription)
                completionHandler(error)
                return
            }

            let fd = self.resolveTunnelFileDescriptor()
            self.activeTunFd = fd
            os_log("Resolved utun fd=%d, home=%{public}@", log: self.logger, type: .info, fd, self.activeHomeDir)

            do {
                let yaml = try String(contentsOfFile: self.activeConfigPath, encoding: .utf8)
                try self.startCore(homeDir: self.activeHomeDir, yaml: yaml, tunFd: fd)
                self.startMemoryGuard()
                completionHandler(nil)
            } catch {
                os_log("Failed to start mihomo core: %{public}@", log: self.logger, type: .error, error.localizedDescription)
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
                try reloadCore(yaml: yaml, tunFd: activeTunFd)
                completionHandler?("{\"ok\":true}".data(using: .utf8))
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

    private func buildNetworkSettings() -> NEPacketTunnelNetworkSettings {
        let settings = NEPacketTunnelNetworkSettings(tunnelRemoteAddress: "198.18.0.1")
        settings.mtu = 9000

        let ipv4 = NEIPv4Settings(addresses: ["198.18.0.1"], subnetMasks: ["255.255.0.0"])
        ipv4.includedRoutes = [NEIPv4Route.default()]
        ipv4.excludedRoutes = [
            NEIPv4Route(destinationAddress: "10.0.0.0", subnetMask: "255.0.0.0"),
            NEIPv4Route(destinationAddress: "127.0.0.0", subnetMask: "255.0.0.0"),
            NEIPv4Route(destinationAddress: "169.254.0.0", subnetMask: "255.255.0.0"),
            NEIPv4Route(destinationAddress: "172.16.0.0", subnetMask: "255.240.0.0"),
            NEIPv4Route(destinationAddress: "192.168.0.0", subnetMask: "255.255.0.0"),
        ]
        settings.ipv4Settings = ipv4

        let ipv6 = NEIPv6Settings(addresses: ["fdfe:dcba:9876::1"], networkPrefixLengths: [126])
        ipv6.includedRoutes = [NEIPv6Route.default()]
        settings.ipv6Settings = ipv6

        let dns = NEDNSSettings(servers: ["198.18.0.2"])
        dns.matchDomains = [""]
        settings.dnsSettings = dns

        return settings
    }

    private func resolveTunnelFileDescriptor() -> Int {
        if let fd = packetFlow.value(forKeyPath: "socket.fileDescriptor") as? Int32, fd > 0 {
            return Int(fd)
        }
        var buf = [CChar](repeating: 0, count: Int(IFNAMSIZ))
        for fd: Int32 in 0..<1024 {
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
        let interval: Int = 25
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

    private func startCore(homeDir: String, yaml: String, tunFd: Int) throws {
        #if canImport(LibMihomo)
        var err: NSError?
        LibmihomoStart(homeDir, yaml, tunFd, "127.0.0.1:9090", "", &err)
        if let err = err {
            throw err
        }
        #else
        os_log("LibMihomo.xcframework not linked in this build", log: logger, type: .default)
        #endif
    }

    private func reloadCore(yaml: String, tunFd: Int) throws {
        #if canImport(LibMihomo)
        var err: NSError?
        LibmihomoReload(yaml, tunFd, "127.0.0.1:9090", "", &err)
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