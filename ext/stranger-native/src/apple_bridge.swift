import Foundation
import NetworkExtension
import CoreImage
import CoreGraphics
import ImageIO
#if os(macOS)
import AppKit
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