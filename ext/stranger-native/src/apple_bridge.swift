import Foundation
import NetworkExtension
import CoreImage
import CoreGraphics
import ImageIO
#if os(macOS)
import AppKit
import CryptoKit
#elseif os(iOS)
import UIKit
import AVFoundation
#endif

private let defaultAppGroup = "group.io.augite.stranger"
private let defaultTunnelBundleId = "io.augite.stranger.PacketTunnel"

private func appGroupId() -> String {
    if let configured = Bundle.main.object(forInfoDictionaryKey: "StrangerAppGroup") as? String,
       !configured.isEmpty {
        return configured
    }
    return defaultAppGroup
}

private func tunnelBundleId() -> String {
    if let bundleId = Bundle.main.bundleIdentifier,
       !bundleId.isEmpty,
       !bundleId.hasPrefix("com.example.") {
        return "\(bundleId).PacketTunnel"
    }
    return defaultTunnelBundleId
}

private func writeCString(_ value: String, to buffer: UnsafeMutablePointer<CChar>?, capacity: Int32) -> Int32 {
    guard let buffer = buffer, capacity > 0 else { return -1 }
    let bytes = Array(value.utf8)
    let maxCopy = min(bytes.count, Int(capacity) - 1)
    for i in 0..<maxCopy {
        buffer[i] = CChar(bitPattern: bytes[i])
    }
    buffer[maxCopy] = 0
    return Int32(maxCopy)
}

private func loadManagerSync() -> (NETunnelProviderManager?, Error?) {
    // Headless test runners have no app bundle identifier; skip NE IPC cleanly.
    guard let bid = Bundle.main.bundleIdentifier, !bid.isEmpty else {
        return (nil, nil)
    }

    let sem = DispatchSemaphore(value: 0)
    var found: NETunnelProviderManager?
    var loadError: Error?
    let targetId = tunnelBundleId()

    NETunnelProviderManager.loadAllFromPreferences { managers, error in
        if let error = error {
            loadError = error
        } else if let managers = managers {
            found = managers.first { manager in
                (manager.protocolConfiguration as? NETunnelProviderProtocol)?
                    .providerBundleIdentifier == targetId
            } ?? managers.first
        }
        sem.signal()
    }

    _ = sem.wait(timeout: .now() + .seconds(2))
    return (found, loadError)
}

@_cdecl("stranger_apple_group_container_path")
public func stranger_apple_group_container_path(
    _ buf: UnsafeMutablePointer<CChar>?,
    _ bufLen: Int32
) -> Int32 {
    // Headless test runners have no app bundle identifier; skip the signed App Group container.
    guard let bid = Bundle.main.bundleIdentifier, !bid.isEmpty else {
        return -1
    }
    guard let url = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: appGroupId()
    ) else {
        return -1
    }
    let path = url.path
    if path.utf8.count >= Int(bufLen) {
        return -2
    }
    return writeCString(path, to: buf, capacity: bufLen)
}

@_cdecl("stranger_apple_vpn_status")
public func stranger_apple_vpn_status() -> Int32 {
    let (manager, _) = loadManagerSync()
    guard let manager = manager else {
        return 0
    }
    return Int32(manager.connection.status.rawValue)
}

private func configureOnDemand(_ manager: NETunnelProviderManager, enabled: Bool) {
    manager.isOnDemandEnabled = enabled
    if enabled {
        let rule = NEOnDemandRuleConnect()
        rule.interfaceTypeMatch = .any
        manager.onDemandRules = [rule]
    } else {
        manager.onDemandRules = []
    }
}

@_cdecl("stranger_apple_vpn_start")
public func stranger_apple_vpn_start(
    _ configPathPtr: UnsafePointer<CChar>?,
    _ controllerAddrPtr: UnsafePointer<CChar>?,
    _ controllerSecretPtr: UnsafePointer<CChar>?,
    _ ipv6Enabled: Int32,
    _ onDemand: Int32,
    _ errBuf: UnsafeMutablePointer<CChar>?,
    _ errLen: Int32
) -> Int32 {
    let (existing, _) = loadManagerSync()
    let manager = existing ?? NETunnelProviderManager()

    let groupId = appGroupId()
    let tunnelId = tunnelBundleId()
    let cfgPath = configPathPtr.map { String(cString: $0) } ?? ""
    let rawCtrlAddr = controllerAddrPtr
        .map { String(cString: $0).trimmingCharacters(in: .whitespacesAndNewlines) } ?? ""
    let ctrlAddr = rawCtrlAddr.isEmpty ? "127.0.0.1:9090" : rawCtrlAddr
    let ctrlSecret = controllerSecretPtr.map { String(cString: $0) } ?? ""
    let ipv6 = (ipv6Enabled != 0)

    let proto = NETunnelProviderProtocol()
    proto.providerBundleIdentifier = tunnelId
    proto.serverAddress = "Stranger"
    proto.providerConfiguration = [
        "configPath": cfgPath,
        "appGroup": groupId,
        "controllerAddr": ctrlAddr,
        "controllerSecret": ctrlSecret,
        "ipv6Enabled": ipv6,
    ]

    manager.localizedDescription = "Stranger"
    manager.protocolConfiguration = proto
    manager.isEnabled = true
    configureOnDemand(manager, enabled: onDemand != 0)

    let saveSem = DispatchSemaphore(value: 0)
    var saveErr: Error?
    manager.saveToPreferences { error in
        saveErr = error
        saveSem.signal()
    }
    let saveResult = saveSem.wait(timeout: .now() + .seconds(45))

    if saveResult == .timedOut {
        _ = writeCString("等待系统 VPN 权限确认超时，请重试", to: errBuf, capacity: errLen)
        return -1
    }
    if let saveErr = saveErr {
        _ = writeCString(saveErr.localizedDescription, to: errBuf, capacity: errLen)
        return -1
    }

    let reloadSem = DispatchSemaphore(value: 0)
    manager.loadFromPreferences { _ in
        reloadSem.signal()
    }
    _ = reloadSem.wait(timeout: .now() + .seconds(5))

    do {
        try manager.connection.startVPNTunnel(options: [
            "configPath": cfgPath as NSString,
            "appGroup": groupId as NSString,
            "controllerAddr": ctrlAddr as NSString,
            "controllerSecret": ctrlSecret as NSString,
            "ipv6Enabled": NSNumber(value: ipv6),
        ])
        return 0
    } catch {
        _ = writeCString(error.localizedDescription, to: errBuf, capacity: errLen)
        return -2
    }
}

@_cdecl("stranger_apple_vpn_stop")
public func stranger_apple_vpn_stop() -> Int32 {
    let (manager, _) = loadManagerSync()
    guard let manager = manager else {
        return 0
    }
    if manager.isOnDemandEnabled {
        configureOnDemand(manager, enabled: false)
        let sem = DispatchSemaphore(value: 0)
        manager.saveToPreferences { _ in
            sem.signal()
        }
        _ = sem.wait(timeout: .now() + .seconds(5))
    }
    manager.connection.stopVPNTunnel()
    return 0
}

@_cdecl("stranger_apple_vpn_set_on_demand")
public func stranger_apple_vpn_set_on_demand(_ enabled: Int32) -> Int32 {
    let (manager, _) = loadManagerSync()
    guard let manager = manager else {
        return 0
    }
    configureOnDemand(manager, enabled: enabled != 0)
    let sem = DispatchSemaphore(value: 0)
    var saveErr: Error?
    manager.saveToPreferences { error in
        saveErr = error
        sem.signal()
    }
    let res = sem.wait(timeout: .now() + .seconds(8))
    if res == .timedOut || saveErr != nil {
        return -1
    }
    return 0
}

@_cdecl("stranger_apple_vpn_send_message")
public func stranger_apple_vpn_send_message(
    _ msgPtr: UnsafePointer<CChar>?,
    _ outBuf: UnsafeMutablePointer<CChar>?,
    _ outLen: Int32
) -> Int32 {
    guard let msgPtr = msgPtr else { return -1 }
    let (manager, _) = loadManagerSync()
    guard let session = manager?.connection as? NETunnelProviderSession else {
        return -2
    }

    let payload = Data(String(cString: msgPtr).utf8)
    let sem = DispatchSemaphore(value: 0)
    var responseData: Data?

    do {
        try session.sendProviderMessage(payload) { data in
            responseData = data
            sem.signal()
        }
    } catch {
        return -3
    }

    _ = sem.wait(timeout: .now() + .seconds(4))
    if let data = responseData, let text = String(data: data, encoding: .utf8) {
        return writeCString(text, to: outBuf, capacity: outLen)
    }
    return 0
}

@_cdecl("stranger_apple_lan_ipv4")
public func stranger_apple_lan_ipv4(
    _ outBuf: UnsafeMutablePointer<CChar>?,
    _ outLen: Int32
) -> Int32 {
    var ifaddrPtr: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&ifaddrPtr) == 0, let firstAddr = ifaddrPtr else {
        return -1
    }
    defer { freeifaddrs(ifaddrPtr) }

    let ignoredPrefixes = [
        "lo", "utun", "tun", "tap", "ppp", "ipsec", "wg",
        "awdl", "llw", "bridge", "vmnet", "vmenet", "anpi", "anri", "ap", "gif", "stf", "nan",
    ]

    var bestIp: String?
    var bestScore = -1
    var bestEnIndex = Int.max

    var cursor: UnsafeMutablePointer<ifaddrs>? = firstAddr
    while let ptr = cursor {
        defer { cursor = ptr.pointee.ifa_next }
        let ifa = ptr.pointee
        let flags = Int32(ifa.ifa_flags)
        let isUp = (flags & IFF_UP) != 0
        let isRunning = (flags & IFF_RUNNING) != 0
        let isLoopback = (flags & IFF_LOOPBACK) != 0
        let isP2P = (flags & IFF_POINTOPOINT) != 0
        guard isUp, isRunning, !isLoopback, !isP2P else { continue }
        guard let addrPtr = ifa.ifa_addr, addrPtr.pointee.sa_family == UInt8(AF_INET) else { continue }

        let name = String(cString: ifa.ifa_name)
        if ignoredPrefixes.contains(where: { name.hasPrefix($0) }) {
            continue
        }

        var sin = sockaddr_in()
        memcpy(&sin, addrPtr, MemoryLayout<sockaddr_in>.size)
        let raw = UInt32(bigEndian: sin.sin_addr.s_addr)
        let a = (raw >> 24) & 0xff
        let b = (raw >> 16) & 0xff
        let c = (raw >> 8) & 0xff
        let d = raw & 0xff

        // Exclude loopback, unspecified, link-local (169.254/16), TUN fake-ip (198.18/15),
        // CGNAT/Tailscale (100.64/10), and multicast/reserved (>=224).
        if a == 0 || a == 127 || a >= 224 { continue }
        if a == 169 && b == 254 { continue }
        if a == 198 && (b == 18 || b == 19) { continue }
        if a == 100 && (b >= 64 && b <= 127) { continue }

        let isPrivate = (a == 192 && b == 168) || a == 10 || (a == 172 && b >= 16 && b <= 31)
        let isEn = name.hasPrefix("en")
        let enIndex = isEn ? (Int(name.dropFirst(2)) ?? Int.max) : Int.max

        let score: Int
        if name == "en0" && isPrivate {
            score = 100
        } else if isEn && isPrivate {
            score = 90
        } else if isPrivate {
            score = 70
        } else if isEn {
            score = 50
        } else {
            score = 30
        }

        if score > bestScore || (score == bestScore && enIndex < bestEnIndex) {
            bestScore = score
            bestEnIndex = enIndex
            bestIp = "\(a).\(b).\(c).\(d)"
        }
    }

    guard let ip = bestIp else { return 0 }
    return writeCString(ip, to: outBuf, capacity: outLen)
}

@_cdecl("stranger_apple_generate_qr_png_base64")
public func stranger_apple_generate_qr_png_base64(
    _ textPtr: UnsafePointer<CChar>?,
    _ outBuf: UnsafeMutablePointer<CChar>?,
    _ outLen: Int32
) -> Int32 {
    guard let textPtr = textPtr else { return -1 }
    let text = String(cString: textPtr)
    guard let inputData = text.data(using: .utf8),
          let filter = CIFilter(name: "CIQRCodeGenerator") else {
        return -2
    }
    filter.setValue(inputData, forKey: "inputMessage")
    filter.setValue("M", forKey: "inputCorrectionLevel")
    guard let rawOutput = filter.outputImage else { return -3 }

    let scale: CGFloat = 10.0
    let scaled = rawOutput.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    let context = CIContext(options: nil)
    guard let cgImage = context.createCGImage(scaled, from: scaled.extent) else { return -4 }

    let mutableData = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(mutableData, "public.png" as CFString, 1, nil) else {
        return -5
    }
    CGImageDestinationAddImage(dest, cgImage, nil)
    guard CGImageDestinationFinalize(dest) else { return -6 }

    let b64 = (mutableData as Data).base64EncodedString()
    if b64.utf8.count >= Int(outLen) {
        return -7
    }
    return writeCString(b64, to: outBuf, capacity: outLen)
}

@_cdecl("stranger_apple_open_path")
public func stranger_apple_open_path(_ pathPtr: UnsafePointer<CChar>?) -> Int32 {
    guard let pathPtr = pathPtr else { return -1 }
    let path = String(cString: pathPtr)
    #if os(macOS)
    let url = URL(fileURLWithPath: path)
    var opened = false
    let sem = DispatchSemaphore(value: 0)
    DispatchQueue.main.async {
        opened = NSWorkspace.shared.open(url)
        sem.signal()
    }
    _ = sem.wait(timeout: .now() + .seconds(3))
    return opened ? 0 : -2
    #else
    return -3
    #endif
}

#if os(iOS)
private final class StrangerQrScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onComplete: ((String?) -> Void)?
    private var captureSession: AVCaptureSession?
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var finished = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        let session = AVCaptureSession()
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input) else {
            finish(with: nil)
            return
        }
        session.addInput(input)

        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else {
            finish(with: nil)
            return
        }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
        output.metadataObjectTypes = [.qr]

        let preview = AVCaptureVideoPreviewLayer(session: session)
        preview.frame = view.layer.bounds
        preview.videoGravity = .resizeAspectFill
        view.layer.addSublayer(preview)
        self.previewLayer = preview
        self.captureSession = session

        var btnCfg = UIButton.Configuration.filled()
        btnCfg.title = "Cancel"
        btnCfg.baseForegroundColor = .white
        btnCfg.baseBackgroundColor = UIColor.black.withAlphaComponent(0.6)
        btnCfg.cornerStyle = .capsule
        btnCfg.contentInsets = NSDirectionalEdgeInsets(top: 8, leading: 18, bottom: 8, trailing: 18)
        let closeBtn = UIButton(configuration: btnCfg)
        closeBtn.translatesAutoresizingMaskIntoConstraints = false
        closeBtn.addTarget(self, action: #selector(handleCancel), for: .touchUpInside)
        view.addSubview(closeBtn)
        NSLayoutConstraint.activate([
            closeBtn.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
            closeBtn.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
        ])

        DispatchQueue.global(qos: .userInitiated).async {
            session.startRunning()
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.layer.bounds
    }

    @objc private func handleCancel() {
        finish(with: nil)
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard let obj = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
              let val = obj.stringValue, !val.isEmpty else {
            return
        }
        finish(with: val)
    }

    private func finish(with value: String?) {
        guard !finished else { return }
        finished = true
        captureSession?.stopRunning()
        dismiss(animated: true) { [weak self] in
            self?.onComplete?(value)
        }
    }
}

private func topMostViewController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let root = scenes.flatMap { $0.windows }.first(where: { $0.isKeyWindow })?.rootViewController
    var current = root
    while let presented = current?.presentedViewController {
        current = presented
    }
    return current
}
#endif

@_cdecl("stranger_apple_scan_qr")
public func stranger_apple_scan_qr(
    _ outBuf: UnsafeMutablePointer<CChar>?,
    _ outLen: Int32
) -> Int32 {
    #if os(iOS)
    let sem = DispatchSemaphore(value: 0)
    var scanned: String?
    var status: Int32 = -1

    let presentScanner = {
        DispatchQueue.main.async {
            guard let presenter = topMostViewController() else {
                status = -3
                sem.signal()
                return
            }
            let vc = StrangerQrScannerViewController()
            vc.modalPresentationStyle = .fullScreen
            vc.onComplete = { value in
                scanned = value
                status = (value != nil) ? 0 : -4
                sem.signal()
            }
            presenter.present(vc, animated: true)
        }
    }

    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
        presentScanner()
    case .notDetermined:
        AVCaptureDevice.requestAccess(for: .video) { granted in
            if granted {
                presentScanner()
            } else {
                status = -2
                sem.signal()
            }
        }
    default:
        return -2
    }

    _ = sem.wait(timeout: .now() + .seconds(120))
    if let val = scanned {
        return writeCString(val, to: outBuf, capacity: outLen)
    }
    return status
    #else
    return -1
    #endif
}

// MARK: - macOS One-Click CLI Symlink Install / Check / Uninstall (Zero Residue)

#if os(macOS)
private let strangerCliBinaryName = "stranger"
private let strangerCliMarker = Data("STRANGER_CLI_BINARY_V1".utf8)

private func sha256Hex(_ data: Data) -> String {
    let digest = SHA256.hash(data: data)
    return digest.map { String(format: "%02x", $0) }.joined()
}

private func realUserHomeDir() -> String {
    if let pw = getpwuid(getuid()), let dir = pw.pointee.pw_dir {
        let s = String(cString: dir)
        if !s.isEmpty {
            return s
        }
    }
    let home = NSHomeDirectory()
    if let range = home.range(of: "/Library/Containers/") {
        return String(home[..<range.lowerBound])
    }
    return home
}

private func currentAppExecutablePath() -> String {
    if let exec = Bundle.main.executablePath, !exec.isEmpty {
        return URL(fileURLWithPath: exec).standardizedFileURL.path
    }
    return ""
}

private func isStrangerExecutableDestination(_ dest: String) -> Bool {
    if dest.hasSuffix("/Contents/MacOS/Stranger") || dest.hasSuffix("/stranger-macos-host") {
        return true
    }
    // NSH dev signed host binaries (e.g. .../.nsh/signed/nsh-app-...-macos-host)
    if dest.contains("/.nsh/signed/") && dest.hasSuffix("-macos-host") {
        return true
    }
    return false
}

private func isOwnedCliEntry(at linkURL: URL, expectedTarget: String, expectedSha: String) -> Bool {
    let fm = FileManager.default
    guard let attrs = try? fm.attributesOfItem(atPath: linkURL.path),
          let fileType = attrs[.type] as? FileAttributeType else {
        return false
    }
    if fileType == .typeSymbolicLink {
        guard let dest = try? fm.destinationOfSymbolicLink(atPath: linkURL.path) else {
            return false
        }
        if !expectedTarget.isEmpty && dest == expectedTarget {
            return true
        }
        return isStrangerExecutableDestination(dest)
    }
    // Legacy copied binary migration support
    if let data = try? Data(contentsOf: linkURL) {
        if !expectedSha.isEmpty && sha256Hex(data).lowercased() == expectedSha.lowercased() {
            return true
        }
        return data.range(of: strangerCliMarker) != nil
    }
    return false
}

private func installSymlinkAtomically(targetExecutable: String, into dirURL: URL) throws -> URL {
    let fm = FileManager.default
    let linkURL = dirURL.appendingPathComponent(strangerCliBinaryName)

    // Use attributesOfItem (lstat) so broken symlinks are also detected.
    if (try? fm.attributesOfItem(atPath: linkURL.path)) != nil {
        if !isOwnedCliEntry(at: linkURL, expectedTarget: targetExecutable, expectedSha: "") {
            throw NSError(
                domain: "io.augite.stranger.cli",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "目标路径 \(linkURL.path) 已存在非 Stranger 创建的文件，已中止覆盖"]
            )
        }
        try fm.removeItem(at: linkURL)
    }

    try fm.createSymbolicLink(atPath: linkURL.path, withDestinationPath: targetExecutable)
    return linkURL
}

private func createBookmarkBase64(for dirURL: URL) -> String {
    if let data = try? dirURL.bookmarkData(
        options: .withSecurityScope,
        includingResourceValuesForKeys: nil,
        relativeTo: nil
    ) {
        return data.base64EncodedString()
    }
    if let data = try? dirURL.bookmarkData(
        options: [],
        includingResourceValuesForKeys: nil,
        relativeTo: nil
    ) {
        return data.base64EncodedString()
    }
    return ""
}

private func isAppSandboxed() -> Bool {
    ProcessInfo.processInfo.environment["APP_SANDBOX_CONTAINER_ID"] != nil
}

private func resolveBookmarkedDir(_ bookmarkB64: String) -> URL? {
    guard !bookmarkB64.isEmpty, let data = Data(base64Encoded: bookmarkB64) else {
        return nil
    }
    var stale = false
    if let url = try? URL(
        resolvingBookmarkData: data,
        options: [.withSecurityScope],
        relativeTo: nil,
        bookmarkDataIsStale: &stale
    ) {
        return url
    }
    // Never fall back to a non-security-scoped URL inside App Sandbox: it yields a URL
    // whose startAccessingSecurityScopedResource() fails and causes EPERM on lstat().
    if isAppSandboxed() {
        return nil
    }
    if let url = try? URL(
        resolvingBookmarkData: data,
        options: [],
        relativeTo: nil,
        bookmarkDataIsStale: &stale
    ) {
        return url
    }
    return nil
}
#endif

@_cdecl("stranger_apple_app_executable_path")
public func stranger_apple_app_executable_path(
    _ outBuf: UnsafeMutablePointer<CChar>?,
    _ outLen: Int32
) -> Int32 {
    #if os(macOS)
    let path = currentAppExecutablePath()
    if path.isEmpty {
        return -1
    }
    return writeCString(path, to: outBuf, capacity: outLen)
    #else
    return -1
    #endif
}

@_cdecl("stranger_apple_pick_and_link_cli")
public func stranger_apple_pick_and_link_cli(
    _ targetExecPtr: UnsafePointer<CChar>?,
    _ defaultDirPtr: UnsafePointer<CChar>?,
    _ promptPtr: UnsafePointer<CChar>?,
    _ buttonTitlePtr: UnsafePointer<CChar>?,
    _ outJsonBuf: UnsafeMutablePointer<CChar>?,
    _ outJsonLen: Int32,
    _ errBuf: UnsafeMutablePointer<CChar>?,
    _ errLen: Int32
) -> Int32 {
    #if os(macOS)
    let targetExec = targetExecPtr.map { String(cString: $0) } ?? currentAppExecutablePath()
    guard !targetExec.isEmpty else {
        _ = writeCString("无法定位 Stranger 应用可执行文件路径", to: errBuf, capacity: errLen)
        return -1
    }
    let realHome = realUserHomeDir()
    let localBinDir = (realHome as NSString).appendingPathComponent(".local/bin")
    let localDir = (realHome as NSString).appendingPathComponent(".local")
    let rawDefaultDir = defaultDirPtr
        .map { String(cString: $0).trimmingCharacters(in: .whitespacesAndNewlines) } ?? ""
    let defaultDir = rawDefaultDir.isEmpty ? localBinDir : rawDefaultDir
    let promptText = promptPtr.map { String(cString: $0) } ?? "请选择安装 stranger CLI 链接的目录"
    let buttonText = buttonTitlePtr.map { String(cString: $0) } ?? "安装到此目录"

    let sem = DispatchSemaphore(value: 0)
    var rc: Int32 = -1
    var jsonOut = ""
    var errOut = ""

    DispatchQueue.main.async {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.showsHiddenFiles = true
        panel.message = promptText
        panel.prompt = buttonText

        let isSandboxed = ProcessInfo.processInfo.environment["APP_SANDBOX_CONTAINER_ID"] != nil
        if isSandboxed {
            // Powerbox runs out-of-process and can open ~/.local/bin even when sandbox denies stat().
            panel.directoryURL = URL(fileURLWithPath: defaultDir, isDirectory: true)
        } else {
            if defaultDir == localBinDir {
                try? FileManager.default.createDirectory(
                    atPath: localBinDir,
                    withIntermediateDirectories: true
                )
            }
            let candidates = [
                defaultDir,
                localBinDir,
                localDir,
                realHome,
                "/opt/homebrew/bin",
                "/usr/local/bin",
            ]
            for candidate in candidates {
                var isDir: ObjCBool = false
                if FileManager.default.fileExists(atPath: candidate, isDirectory: &isDir), isDir.boolValue {
                    panel.directoryURL = URL(fileURLWithPath: candidate, isDirectory: true)
                    break
                }
            }
        }

        NSApp.activate(ignoringOtherApps: true)
        let response = panel.runModal()
        guard response == .OK, let dirURL = panel.url else {
            rc = -2
            errOut = "已取消安装"
            sem.signal()
            return
        }

        let accessed = dirURL.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                dirURL.stopAccessingSecurityScopedResource()
            }
        }

        do {
            let linkURL = try installSymlinkAtomically(targetExecutable: targetExec, into: dirURL)
            let bookmarkB64 = createBookmarkBase64(for: dirURL)
            let obj: [String: String] = [
                "dirPath": dirURL.path,
                "installPath": linkURL.path,
                "targetPath": targetExec,
                "bookmarkBase64": bookmarkB64,
            ]
            if let encoded = try? JSONSerialization.data(withJSONObject: obj),
               let str = String(data: encoded, encoding: .utf8) {
                jsonOut = str
                rc = 0
            } else {
                errOut = "序列化安装结果失败"
                rc = -3
            }
        } catch {
            errOut = "创建链接 \(dirURL.path)/\(strangerCliBinaryName) 失败: \(error.localizedDescription)（如目录需要管理员权限，建议改选 ~/.local/bin）"
            rc = -4
        }
        sem.signal()
    }

    _ = sem.wait(timeout: .now() + .seconds(300))
    if rc == 0 {
        return writeCString(jsonOut, to: outJsonBuf, capacity: outJsonLen) >= 0 ? 0 : -5
    }
    _ = writeCString(errOut, to: errBuf, capacity: errLen)
    return rc
    #else
    _ = writeCString("仅支持 macOS", to: errBuf, capacity: errLen)
    return -1
    #endif
}

@_cdecl("stranger_apple_link_cli_with_bookmark")
public func stranger_apple_link_cli_with_bookmark(
    _ bookmarkPtr: UnsafePointer<CChar>?,
    _ targetExecPtr: UnsafePointer<CChar>?,
    _ errBuf: UnsafeMutablePointer<CChar>?,
    _ errLen: Int32
) -> Int32 {
    #if os(macOS)
    guard let bookmarkPtr = bookmarkPtr else {
        _ = writeCString("参数无效", to: errBuf, capacity: errLen)
        return -1
    }
    let targetExec = targetExecPtr.map { String(cString: $0) } ?? currentAppExecutablePath()
    guard !targetExec.isEmpty else {
        _ = writeCString("无法定位应用可执行文件", to: errBuf, capacity: errLen)
        return -1
    }
    let b64 = String(cString: bookmarkPtr)
    guard let dirURL = resolveBookmarkedDir(b64) else {
        _ = writeCString("目录授权已失效", to: errBuf, capacity: errLen)
        return -2
    }
    let accessed = dirURL.startAccessingSecurityScopedResource()
    defer {
        if accessed {
            dirURL.stopAccessingSecurityScopedResource()
        }
    }
    do {
        _ = try installSymlinkAtomically(targetExecutable: targetExec, into: dirURL)
        return 0
    } catch {
        _ = writeCString("更新 CLI 链接失败: \(error.localizedDescription)", to: errBuf, capacity: errLen)
        return -3
    }
    #else
    return -1
    #endif
}

/// Returns:
/// - `1`: symlink exists (writes symlink destination to `outTargetBuf`)
/// - `2`: legacy regular file exists (caller should offer one-click update to symlink)
/// - `0`: confirmed missing (ENOENT / ENOTDIR)
/// - `-1`: cannot determine (e.g. EPERM / sandboxed without valid security-scoped bookmark)
@_cdecl("stranger_apple_check_cli_with_bookmark")
public func stranger_apple_check_cli_with_bookmark(
    _ bookmarkPtr: UnsafePointer<CChar>?,
    _ installPathPtr: UnsafePointer<CChar>?,
    _ outTargetBuf: UnsafeMutablePointer<CChar>?,
    _ outTargetLen: Int32
) -> Int32 {
    #if os(macOS)
    let b64 = bookmarkPtr.map { String(cString: $0) } ?? ""
    let fallbackPath = installPathPtr.map { String(cString: $0) } ?? ""
    let sandboxed = isAppSandboxed()

    let inspect: (URL) -> Int32 = { linkURL in
        var st = stat()
        if lstat(linkURL.path, &st) != 0 {
            let err = errno
            if err == ENOENT || err == ENOTDIR {
                return 0
            }
            return -1
        }
        if (st.st_mode & S_IFMT) == S_IFLNK {
            if let dest = try? FileManager.default.destinationOfSymbolicLink(atPath: linkURL.path) {
                _ = writeCString(dest, to: outTargetBuf, capacity: outTargetLen)
            }
            return 1
        }
        return 2
    }

    if let dirURL = resolveBookmarkedDir(b64) {
        let accessed = dirURL.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                dirURL.stopAccessingSecurityScopedResource()
            }
        }
        let rc = inspect(dirURL.appendingPathComponent(strangerCliBinaryName))
        if rc == 0 && sandboxed && !accessed {
            return -1
        }
        return rc
    }

    if !fallbackPath.isEmpty {
        return inspect(URL(fileURLWithPath: fallbackPath))
    }
    return sandboxed && !b64.isEmpty ? -1 : 0
    #else
    return 0
    #endif
}

@_cdecl("stranger_apple_uninstall_cli_with_bookmark")
public func stranger_apple_uninstall_cli_with_bookmark(
    _ bookmarkPtr: UnsafePointer<CChar>?,
    _ expectedTargetPtr: UnsafePointer<CChar>?,
    _ expectedShaPtr: UnsafePointer<CChar>?,
    _ installPathPtr: UnsafePointer<CChar>?,
    _ dirPathPtr: UnsafePointer<CChar>?,
    _ errBuf: UnsafeMutablePointer<CChar>?,
    _ errLen: Int32
) -> Int32 {
    #if os(macOS)
    let b64 = bookmarkPtr.map { String(cString: $0) } ?? ""
    let expectedTarget = expectedTargetPtr.map { String(cString: $0) } ?? ""
    let expectedSha = expectedShaPtr.map { String(cString: $0) } ?? ""
    let installPath = installPathPtr.map { String(cString: $0) } ?? ""
    let dirPath = dirPathPtr.map { String(cString: $0) } ?? ""
    let sandboxed = isAppSandboxed()

    let removeInsideDir: (URL) -> (Int32, String) = { dirURL in
        let accessed = dirURL.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                dirURL.stopAccessingSecurityScopedResource()
            }
        }
        let fm = FileManager.default
        let linkURL = dirURL.appendingPathComponent(strangerCliBinaryName)
        var st = stat()
        if lstat(linkURL.path, &st) != 0 {
            let err = errno
            if err == ENOENT || err == ENOTDIR {
                return (0, "")
            }
            return (-6, "无权访问 \(linkURL.path)")
        }
        guard isOwnedCliEntry(at: linkURL, expectedTarget: expectedTarget, expectedSha: expectedSha) else {
            return (-4, "目标路径 \(linkURL.path) 不是由 Stranger 安装的 CLI，已中止删除以防误删")
        }
        do {
            try fm.removeItem(at: linkURL)
            return (0, "")
        } catch {
            return (-5, "删除 \(linkURL.path) 失败: \(error.localizedDescription)")
        }
    }

    // 1. Primary path: resolve saved security-scoped bookmark (zero prompt, true one-click uninstall)
    if let dirURL = resolveBookmarkedDir(b64) {
        let (rc, err) = removeInsideDir(dirURL)
        if rc == 0 {
            return 0
        }
        if !(sandboxed && rc == -6) {
            _ = writeCString(err, to: errBuf, capacity: errLen)
            return rc
        }
    }

    // 2. Unsandboxed dev fallback: direct path removal
    if !sandboxed && !installPath.isEmpty {
        let parentURL = URL(fileURLWithPath: installPath).deletingLastPathComponent()
        let (rc, err) = removeInsideDir(parentURL)
        if rc == 0 {
            return 0
        }
        _ = writeCString(err, to: errBuf, capacity: errLen)
        return rc
    }

    // 3. Sandboxed fallback if bookmark was invalidated: ask user once to authorize the install directory
    let sem = DispatchSemaphore(value: 0)
    var rc: Int32 = -1
    var errOut = ""
    DispatchQueue.main.async {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = false
        panel.showsHiddenFiles = true
        panel.message = "目录授权已过期，请确认 \(dirPath.isEmpty ? "CLI 所在目录" : dirPath) 以彻底卸载 stranger CLI"
        panel.prompt = "授权并卸载"
        if !dirPath.isEmpty {
            panel.directoryURL = URL(fileURLWithPath: dirPath, isDirectory: true)
        }
        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, let dirURL = panel.url else {
            rc = -2
            errOut = "已取消卸载"
            sem.signal()
            return
        }
        let res = removeInsideDir(dirURL)
        rc = res.0
        errOut = res.1
        sem.signal()
    }
    _ = sem.wait(timeout: .now() + .seconds(300))
    if rc != 0 {
        _ = writeCString(errOut, to: errBuf, capacity: errLen)
    }
    return rc
    #else
    return 0
    #endif
}