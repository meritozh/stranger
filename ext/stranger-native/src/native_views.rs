#![cfg(any(target_os = "macos", target_os = "ios"))]

use serde_json::{json, Value};
use std::ffi::{c_char, c_int, c_void, CString};
use std::sync::atomic::{AtomicBool, Ordering};

pub static NATIVE_CONTROLS_REGISTERED: AtomicBool = AtomicBool::new(false);

type IntCallback = extern "C" fn(*mut c_void, c_int);

unsafe extern "C" {
    fn stranger_switch_create(ctx: *mut c_void, cb: IntCallback) -> *mut c_void;
    fn stranger_switch_size(ptr: *mut c_void, out_w: *mut f32, out_h: *mut f32);
    fn stranger_switch_set_checked(ptr: *mut c_void, checked: c_int);
    fn stranger_switch_set_disabled(ptr: *mut c_void, disabled: c_int);
    fn stranger_switch_set_label(ptr: *mut c_void, label: *const c_char);
    fn stranger_switch_detach(ptr: *mut c_void);

    fn stranger_segmented_create(ctx: *mut c_void, cb: IntCallback) -> *mut c_void;
    fn stranger_segmented_height(ptr: *mut c_void) -> f32;
    fn stranger_segmented_set_labels(ptr: *mut c_void, json_labels: *const c_char);
    fn stranger_segmented_set_selected(ptr: *mut c_void, index: c_int);
    fn stranger_segmented_set_compact(ptr: *mut c_void, compact: c_int);
    fn stranger_segmented_detach(ptr: *mut c_void);
}

#[cfg(target_os = "macos")]
pub mod macos_impl {
    use super::*;
    use nsh_platform_macos::{
        objc2::rc::Retained,
        objc2_app_kit::NSView,
        ComponentContext, Components, NativeComponent,
    };
    use std::rc::Rc;

    extern "C" fn on_switch_change(ctx_ptr: *mut c_void, checked: c_int) {
        if ctx_ptr.is_null() {
            return;
        }
        let ctx = unsafe { &*(ctx_ptr as *const ComponentContext) };
        ctx.emit("change", json!({ "checked": checked != 0 }));
    }

    extern "C" fn on_segmented_change(ctx_ptr: *mut c_void, index: c_int) {
        if ctx_ptr.is_null() {
            return;
        }
        let ctx = unsafe { &*(ctx_ptr as *const ComponentContext) };
        ctx.emit("change", json!({ "index": index }));
    }

    struct MacSwitch {
        view: Retained<NSView>,
        raw_ptr: *mut c_void,
        _ctx_box: Box<ComponentContext>,
    }

    impl MacSwitch {
        fn new(context: ComponentContext) -> Self {
            let mut ctx_box = Box::new(context.clone());
            let ctx_ptr = (&mut *ctx_box) as *mut ComponentContext as *mut c_void;
            let raw_ptr = unsafe { stranger_switch_create(ctx_ptr, on_switch_change) };
            let mut w: f32 = 42.0;
            let mut h: f32 = 24.0;
            unsafe { stranger_switch_size(raw_ptr, &mut w, &mut h) };
            context.set_size(w, h);
            let view = unsafe {
                Retained::from_raw(raw_ptr as *mut NSView)
                    .expect("stranger_switch_create returned null")
            };
            Self {
                view,
                raw_ptr,
                _ctx_box: ctx_box,
            }
        }
    }

    impl Drop for MacSwitch {
        fn drop(&mut self) {
            unsafe { stranger_switch_detach(self.raw_ptr) };
        }
    }

    impl NativeComponent for MacSwitch {
        fn view(&self) -> Retained<NSView> {
            self.view.clone()
        }

        fn set_prop(&mut self, name: &str, value: Option<&Value>) {
            match name {
                "checked" => {
                    let on = value.and_then(|v| v.as_bool()).unwrap_or(false);
                    unsafe { stranger_switch_set_checked(self.raw_ptr, if on { 1 } else { 0 }) };
                }
                "disabled" => {
                    let dis = value.and_then(|v| v.as_bool()).unwrap_or(false);
                    unsafe { stranger_switch_set_disabled(self.raw_ptr, if dis { 1 } else { 0 }) };
                }
                "accessibilityLabel" => {
                    if let Some(s) = value.and_then(|v| v.as_str()) {
                        if let Ok(cs) = CString::new(s) {
                            unsafe { stranger_switch_set_label(self.raw_ptr, cs.as_ptr()) };
                        }
                    }
                }
                _ => {}
            }
        }
    }

    struct MacSegmented {
        view: Retained<NSView>,
        raw_ptr: *mut c_void,
        _ctx_box: Box<ComponentContext>,
    }

    impl MacSegmented {
        fn new(context: ComponentContext) -> Self {
            let mut ctx_box = Box::new(context);
            let ctx_ptr = (&mut *ctx_box) as *mut ComponentContext as *mut c_void;
            let raw_ptr = unsafe { stranger_segmented_create(ctx_ptr, on_segmented_change) };
            let view = unsafe {
                Retained::from_raw(raw_ptr as *mut NSView)
                    .expect("stranger_segmented_create returned null")
            };
            Self {
                view,
                raw_ptr,
                _ctx_box: ctx_box,
            }
        }
    }

    impl Drop for MacSegmented {
        fn drop(&mut self) {
            unsafe { stranger_segmented_detach(self.raw_ptr) };
        }
    }

    impl NativeComponent for MacSegmented {
        fn view(&self) -> Retained<NSView> {
            self.view.clone()
        }

        fn set_prop(&mut self, name: &str, value: Option<&Value>) {
            match name {
                "labels" => {
                    if let Some(v) = value {
                        if let Ok(json_str) = serde_json::to_string(v) {
                            if let Ok(cs) = CString::new(json_str) {
                                unsafe { stranger_segmented_set_labels(self.raw_ptr, cs.as_ptr()) };
                            }
                        }
                    }
                }
                "selectedIndex" => {
                    let idx = value.and_then(|v| v.as_i64()).unwrap_or(0) as c_int;
                    unsafe { stranger_segmented_set_selected(self.raw_ptr, idx) };
                }
                "compact" => {
                    let compact = value.and_then(|v| v.as_bool()).unwrap_or(true);
                    unsafe { stranger_segmented_set_compact(self.raw_ptr, if compact { 1 } else { 0 }) };
                    let _ = unsafe { stranger_segmented_height(self.raw_ptr) };
                }
                _ => {}
            }
        }
    }

    pub fn register(components: &Components) {
        NATIVE_CONTROLS_REGISTERED.store(true, Ordering::Relaxed);
        components.register(
            "stranger.switch",
            Rc::new(|ctx: ComponentContext| -> Box<dyn NativeComponent> {
                Box::new(MacSwitch::new(ctx))
            }),
        );
        components.register(
            "stranger.segmented",
            Rc::new(|ctx: ComponentContext| -> Box<dyn NativeComponent> {
                Box::new(MacSegmented::new(ctx))
            }),
        );
    }
}

#[cfg(target_os = "ios")]
pub mod ios_impl {
    use super::*;
    use nsh_platform_ios::{ComponentContext, Components, NativeComponent};
    use objc2::rc::Retained;
    use objc2_ui_kit::UIView;
    use std::rc::Rc;

    extern "C" fn on_switch_change(ctx_ptr: *mut c_void, checked: c_int) {
        if ctx_ptr.is_null() {
            return;
        }
        let ctx = unsafe { &*(ctx_ptr as *const ComponentContext) };
        ctx.emit("change", json!({ "checked": checked != 0 }));
    }

    extern "C" fn on_segmented_change(ctx_ptr: *mut c_void, index: c_int) {
        if ctx_ptr.is_null() {
            return;
        }
        let ctx = unsafe { &*(ctx_ptr as *const ComponentContext) };
        ctx.emit("change", json!({ "index": index }));
    }

    struct IosSwitch {
        view: Retained<UIView>,
        raw_ptr: *mut c_void,
        _ctx_box: Box<ComponentContext>,
    }

    impl IosSwitch {
        fn new(context: ComponentContext) -> Self {
            let mut ctx_box = Box::new(context.clone());
            let ctx_ptr = (&mut *ctx_box) as *mut ComponentContext as *mut c_void;
            let raw_ptr = unsafe { stranger_switch_create(ctx_ptr, on_switch_change) };
            let mut w: f32 = 51.0;
            let mut h: f32 = 31.0;
            unsafe { stranger_switch_size(raw_ptr, &mut w, &mut h) };
            context.set_size(w, h);
            let view = unsafe {
                Retained::from_raw(raw_ptr as *mut UIView)
                    .expect("stranger_switch_create returned null")
            };
            Self {
                view,
                raw_ptr,
                _ctx_box: ctx_box,
            }
        }
    }

    impl Drop for IosSwitch {
        fn drop(&mut self) {
            unsafe { stranger_switch_detach(self.raw_ptr) };
        }
    }

    impl NativeComponent for IosSwitch {
        fn view(&self) -> &UIView {
            &self.view
        }

        fn set_prop(&mut self, name: &str, value: Option<&Value>) {
            match name {
                "checked" => {
                    let on = value.and_then(|v| v.as_bool()).unwrap_or(false);
                    unsafe { stranger_switch_set_checked(self.raw_ptr, if on { 1 } else { 0 }) };
                }
                "disabled" => {
                    let dis = value.and_then(|v| v.as_bool()).unwrap_or(false);
                    unsafe { stranger_switch_set_disabled(self.raw_ptr, if dis { 1 } else { 0 }) };
                }
                "accessibilityLabel" => {
                    if let Some(s) = value.and_then(|v| v.as_str()) {
                        if let Ok(cs) = CString::new(s) {
                            unsafe { stranger_switch_set_label(self.raw_ptr, cs.as_ptr()) };
                        }
                    }
                }
                _ => {}
            }
        }
    }

    struct IosSegmented {
        view: Retained<UIView>,
        raw_ptr: *mut c_void,
        _ctx_box: Box<ComponentContext>,
    }

    impl IosSegmented {
        fn new(context: ComponentContext) -> Self {
            let mut ctx_box = Box::new(context);
            let ctx_ptr = (&mut *ctx_box) as *mut ComponentContext as *mut c_void;
            let raw_ptr = unsafe { stranger_segmented_create(ctx_ptr, on_segmented_change) };
            let view = unsafe {
                Retained::from_raw(raw_ptr as *mut UIView)
                    .expect("stranger_segmented_create returned null")
            };
            Self {
                view,
                raw_ptr,
                _ctx_box: ctx_box,
            }
        }
    }

    impl Drop for IosSegmented {
        fn drop(&mut self) {
            unsafe { stranger_segmented_detach(self.raw_ptr) };
        }
    }

    impl NativeComponent for IosSegmented {
        fn view(&self) -> &UIView {
            &self.view
        }

        fn set_prop(&mut self, name: &str, value: Option<&Value>) {
            match name {
                "labels" => {
                    if let Some(v) = value {
                        if let Ok(json_str) = serde_json::to_string(v) {
                            if let Ok(cs) = CString::new(json_str) {
                                unsafe { stranger_segmented_set_labels(self.raw_ptr, cs.as_ptr()) };
                            }
                        }
                    }
                }
                "selectedIndex" => {
                    let idx = value.and_then(|v| v.as_i64()).unwrap_or(0) as c_int;
                    unsafe { stranger_segmented_set_selected(self.raw_ptr, idx) };
                }
                "compact" => {
                    let compact = value.and_then(|v| v.as_bool()).unwrap_or(true);
                    unsafe { stranger_segmented_set_compact(self.raw_ptr, if compact { 1 } else { 0 }) };
                    let _ = unsafe { stranger_segmented_height(self.raw_ptr) };
                }
                _ => {}
            }
        }
    }

    pub fn register(components: &Components) {
        NATIVE_CONTROLS_REGISTERED.store(true, Ordering::Relaxed);
        components.register(
            "stranger.switch",
            Rc::new(|ctx: ComponentContext| -> Box<dyn NativeComponent> {
                Box::new(IosSwitch::new(ctx))
            }),
        );
        components.register(
            "stranger.segmented",
            Rc::new(|ctx: ComponentContext| -> Box<dyn NativeComponent> {
                Box::new(IosSegmented::new(ctx))
            }),
        );
    }
}