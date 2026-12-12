import Foundation

#if os(macOS)
import AppKit

public typealias StrangerIntCallback = @convention(c) (UnsafeMutableRawPointer?, Int32) -> Void

// MARK: - Native macOS Liquid Glass Switch (AppKit NSSwitch)

final class StrangerSwitchHost: NSView {
    let control = NSSwitch()
    var callbackCtx: UnsafeMutableRawPointer?
    var callback: StrangerIntCallback?
    private var suppressCallback = false

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        control.translatesAutoresizingMaskIntoConstraints = false
        control.controlSize = .regular
        control.target = self
        control.action = #selector(handleToggle(_:))
        addSubview(control)
        NSLayoutConstraint.activate([
            control.centerXAnchor.constraint(equalTo: centerXAnchor),
            control.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    @objc private func handleToggle(_ sender: NSSwitch) {
        guard !suppressCallback, let cb = callback else { return }
        cb(callbackCtx, sender.state == .on ? 1 : 0)
    }

    func applyChecked(_ on: Bool) {
        suppressCallback = true
        control.state = on ? .on : .off
        suppressCallback = false
    }

    func applyDisabled(_ disabled: Bool) {
        control.isEnabled = !disabled
    }

    func applyLabel(_ label: String) {
        control.setAccessibilityLabel(label)
    }

    func intrinsicSize() -> NSSize {
        let s = control.fittingSize
        return NSSize(width: max(s.width, 38), height: max(s.height, 22))
    }
}

// MARK: - Native macOS Liquid Glass Segmented Control (AppKit NSSegmentedControl)

final class StrangerSegmentedHost: NSView {
    let control = NSSegmentedControl()
    var callbackCtx: UnsafeMutableRawPointer?
    var callback: StrangerIntCallback?
    private var currentLabels: [String] = []
    private var suppressCallback = false

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        control.translatesAutoresizingMaskIntoConstraints = false
        control.segmentStyle = .capsule
        control.trackingMode = .selectOne
        control.segmentDistribution = .fillEqually
        control.controlSize = .large
        control.target = self
        control.action = #selector(handleSelection(_:))
        addSubview(control)
        NSLayoutConstraint.activate([
            control.leadingAnchor.constraint(equalTo: leadingAnchor),
            control.trailingAnchor.constraint(equalTo: trailingAnchor),
            control.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    @objc private func handleSelection(_ sender: NSSegmentedControl) {
        guard !suppressCallback, let cb = callback else { return }
        let idx = sender.selectedSegment
        if idx >= 0 {
            cb(callbackCtx, Int32(idx))
        }
    }

    func applyLabels(_ labels: [String]) {
        if labels == currentLabels { return }
        let prevIdx = control.selectedSegment
        currentLabels = labels
        suppressCallback = true
        control.segmentCount = labels.count
        for (i, title) in labels.enumerated() {
            control.setLabel(title, forSegment: i)
        }
        if prevIdx >= 0 && prevIdx < labels.count {
            control.selectedSegment = prevIdx
        } else if !labels.isEmpty {
            control.selectedSegment = 0
        }
        suppressCallback = false
    }

    func applySelected(_ index: Int) {
        guard index >= 0 && index < control.segmentCount else { return }
        if control.selectedSegment == index { return }
        suppressCallback = true
        control.selectedSegment = index
        suppressCallback = false
    }

    func applyCompact(_ compact: Bool) {
        // Keep macOS 27 full-capsule height (32pt) so toolbar segmented controls match adjacent capsule controls
        control.controlSize = .large
        control.segmentStyle = .capsule
        let _ = compact
    }

    func intrinsicHeight() -> CGFloat {
        let h = control.fittingSize.height
        return max(h, control.controlSize == .large ? 32 : 28)
    }
}

#elseif os(iOS)
import UIKit

public typealias StrangerIntCallback = @convention(c) (UnsafeMutableRawPointer?, Int32) -> Void

// MARK: - Native iOS Liquid Glass Switch (UIKit UISwitch)

final class StrangerSwitchHost: UIView {
    let control = UISwitch()
    var callbackCtx: UnsafeMutableRawPointer?
    var callback: StrangerIntCallback?
    private var suppressCallback = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        control.translatesAutoresizingMaskIntoConstraints = false
        control.onTintColor = .systemGreen
        control.addTarget(self, action: #selector(handleToggle(_:)), for: .valueChanged)
        addSubview(control)
        NSLayoutConstraint.activate([
            control.centerXAnchor.constraint(equalTo: centerXAnchor),
            control.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    @objc private func handleToggle(_ sender: UISwitch) {
        guard !suppressCallback, let cb = callback else { return }
        cb(callbackCtx, sender.isOn ? 1 : 0)
    }

    func applyChecked(_ on: Bool) {
        if control.isOn == on { return }
        suppressCallback = true
        control.setOn(on, animated: window != nil)
        suppressCallback = false
    }

    func applyDisabled(_ disabled: Bool) {
        control.isEnabled = !disabled
    }

    func applyLabel(_ label: String) {
        control.accessibilityLabel = label
    }

    func intrinsicSize() -> CGSize {
        let s = control.intrinsicContentSize
        return CGSize(width: max(s.width, 51), height: max(s.height, 31))
    }
}

// MARK: - Native iOS Liquid Glass Segmented Control (UIKit UISegmentedControl)

final class StrangerSegmentedHost: UIView {
    let control = UISegmentedControl()
    var callbackCtx: UnsafeMutableRawPointer?
    var callback: StrangerIntCallback?
    private var currentLabels: [String] = []
    private var suppressCallback = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        control.translatesAutoresizingMaskIntoConstraints = false
        control.addTarget(self, action: #selector(handleSelection(_:)), for: .valueChanged)
        addSubview(control)
        NSLayoutConstraint.activate([
            control.leadingAnchor.constraint(equalTo: leadingAnchor),
            control.trailingAnchor.constraint(equalTo: trailingAnchor),
            control.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    @objc private func handleSelection(_ sender: UISegmentedControl) {
        guard !suppressCallback, let cb = callback else { return }
        let idx = sender.selectedSegmentIndex
        if idx >= 0 {
            cb(callbackCtx, Int32(idx))
        }
    }

    func applyLabels(_ labels: [String]) {
        if labels == currentLabels { return }
        let prevIdx = control.selectedSegmentIndex
        currentLabels = labels
        suppressCallback = true
        control.removeAllSegments()
        for (i, title) in labels.enumerated() {
            control.insertSegment(withTitle: title, at: i, animated: false)
        }
        if prevIdx >= 0 && prevIdx < labels.count {
            control.selectedSegmentIndex = prevIdx
        } else if !labels.isEmpty {
            control.selectedSegmentIndex = 0
        }
        suppressCallback = false
    }

    func applySelected(_ index: Int) {
        guard index >= 0 && index < control.numberOfSegments else { return }
        if control.selectedSegmentIndex == index { return }
        suppressCallback = true
        control.selectedSegmentIndex = index
        suppressCallback = false
    }

    func applyCompact(_ compact: Bool) {
        let _ = compact
    }

    func intrinsicHeight() -> CGFloat {
        let h = control.intrinsicContentSize.height
        return max(h, 32)
    }
}
#endif

// MARK: - Shared C ABI Exports (macOS + iOS)

@_cdecl("stranger_switch_create")
public func stranger_switch_create(
    _ ctx: UnsafeMutableRawPointer?,
    _ cb: StrangerIntCallback?
) -> UnsafeMutableRawPointer {
    let host = StrangerSwitchHost(frame: .zero)
    host.callbackCtx = ctx
    host.callback = cb
    return Unmanaged.passRetained(host).toOpaque()
}

@_cdecl("stranger_switch_size")
public func stranger_switch_size(
    _ ptr: UnsafeMutableRawPointer?,
    _ outW: UnsafeMutablePointer<Float>?,
    _ outH: UnsafeMutablePointer<Float>?
) {
    guard let ptr = ptr else { return }
    let host = Unmanaged<StrangerSwitchHost>.fromOpaque(ptr).takeUnretainedValue()
    let sz = host.intrinsicSize()
    outW?.pointee = Float(sz.width)
    outH?.pointee = Float(sz.height)
}

@_cdecl("stranger_switch_set_checked")
public func stranger_switch_set_checked(_ ptr: UnsafeMutableRawPointer?, _ checked: Int32) {
    guard let ptr = ptr else { return }
    let host = Unmanaged<StrangerSwitchHost>.fromOpaque(ptr).takeUnretainedValue()
    host.applyChecked(checked != 0)
}

@_cdecl("stranger_switch_set_disabled")
public func stranger_switch_set_disabled(_ ptr: UnsafeMutableRawPointer?, _ disabled: Int32) {
    guard let ptr = ptr else { return }
    let host = Unmanaged<StrangerSwitchHost>.fromOpaque(ptr).takeUnretainedValue()
    host.applyDisabled(disabled != 0)
}

@_cdecl("stranger_switch_set_label")
public func stranger_switch_set_label(_ ptr: UnsafeMutableRawPointer?, _ labelPtr: UnsafePointer<CChar>?) {
    guard let ptr = ptr, let labelPtr = labelPtr else { return }
    let host = Unmanaged<StrangerSwitchHost>.fromOpaque(ptr).takeUnretainedValue()
    host.applyLabel(String(cString: labelPtr))
}

@_cdecl("stranger_switch_detach")
public func stranger_switch_detach(_ ptr: UnsafeMutableRawPointer?) {
    guard let ptr = ptr else { return }
    let host = Unmanaged<StrangerSwitchHost>.fromOpaque(ptr).takeUnretainedValue()
    host.callback = nil
    host.callbackCtx = nil
}

@_cdecl("stranger_segmented_create")
public func stranger_segmented_create(
    _ ctx: UnsafeMutableRawPointer?,
    _ cb: StrangerIntCallback?
) -> UnsafeMutableRawPointer {
    let host = StrangerSegmentedHost(frame: .zero)
    host.callbackCtx = ctx
    host.callback = cb
    return Unmanaged.passRetained(host).toOpaque()
}

@_cdecl("stranger_segmented_height")
public func stranger_segmented_height(_ ptr: UnsafeMutableRawPointer?) -> Float {
    guard let ptr = ptr else { return 32 }
    let host = Unmanaged<StrangerSegmentedHost>.fromOpaque(ptr).takeUnretainedValue()
    return Float(host.intrinsicHeight())
}

@_cdecl("stranger_segmented_set_labels")
public func stranger_segmented_set_labels(
    _ ptr: UnsafeMutableRawPointer?,
    _ jsonPtr: UnsafePointer<CChar>?
) {
    guard let ptr = ptr, let jsonPtr = jsonPtr else { return }
    let host = Unmanaged<StrangerSegmentedHost>.fromOpaque(ptr).takeUnretainedValue()
    let data = Data(String(cString: jsonPtr).utf8)
    if let labels = try? JSONDecoder().decode([String].self, from: data) {
        host.applyLabels(labels)
    }
}

@_cdecl("stranger_segmented_set_selected")
public func stranger_segmented_set_selected(_ ptr: UnsafeMutableRawPointer?, _ index: Int32) {
    guard let ptr = ptr else { return }
    let host = Unmanaged<StrangerSegmentedHost>.fromOpaque(ptr).takeUnretainedValue()
    host.applySelected(Int(index))
}

@_cdecl("stranger_segmented_set_compact")
public func stranger_segmented_set_compact(_ ptr: UnsafeMutableRawPointer?, _ compact: Int32) {
    guard let ptr = ptr else { return }
    let host = Unmanaged<StrangerSegmentedHost>.fromOpaque(ptr).takeUnretainedValue()
    host.applyCompact(compact != 0)
}

@_cdecl("stranger_segmented_detach")
public func stranger_segmented_detach(_ ptr: UnsafeMutableRawPointer?) {
    guard let ptr = ptr else { return }
    let host = Unmanaged<StrangerSegmentedHost>.fromOpaque(ptr).takeUnretainedValue()
    host.callback = nil
    host.callbackCtx = nil
}