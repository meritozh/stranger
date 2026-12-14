# Stranger Design System (Apple macOS 27 & iOS 27 HIG)

## Visual Thesis

Stranger follows Apple's Human Interface Guidelines for macOS 27 and iOS 27:

1. **Clear separation between Controls (Liquid Glass) and Content (Opaque Crisp Surfaces)**:
   - Navigation bars, floating toolbar controls, segmented controls, popovers, dialogs, and HUD toasts use native Apple Liquid Glass (`glassEffect: "regular"` / `"regular interactive"`), with **no opaque fills or fake borders painted over the glass**.
   - Content canvases (`background`: `#ffffff` / `#1e1e1e`) and grouped content containers (`card`: `#f5f5f7` / `#2c2c2e`) remain crisp, quiet, and solid for effortless data legibility.
   - macOS sidebar is an edge-to-edge native `NSVisualEffectMaterial.sidebar` (`behindWindow`) column separated by a 1px hairline, with solid `sidebar-primary` (`#007aff` / `#0a84ff`) active rows.
2. **100% Semantic Theme Tokens (`theme.json`)**:
   - All surfaces, text, borders, status tones (`success`, `warning`, `destructive`), and chart series (`chart-1`, `chart-2`) resolve through `theme.json`. Zero raw hex or palette utility classes appear in presentation TSX.
3. **Unified Monochrome SVG Icon Family (`assets/icons/*.svg` via `src/ui/Icon.tsx`)**:
   - 24×24 viewBox, `1.75px` round-cap/round-join strokes, recolored natively via `ImageStyle.tintColor` from theme tokens. No Unicode characters or emoji are used as UI icons.
4. **4-Layer Dual-Platform Architecture (`src/store` + `src/features` -> `src/ui` + `src/components` -> `src/desktop` & `src/mobile` -> `App.tsx`)**:
   - **Shared Domain & Feature Controllers (`src/store/appStore.ts`, `src/api/native.ts`, `src/types.ts`, `src/features/*`)**: Platform-agnostic signals, lifecycle, polling, formatting, and controller logic (`create*Controller`) with zero JSX and zero platform UI shell imports.
   - **Reusable UI Primitives & Domain Components (`src/ui/`, `src/components/`)**: Parameterized purely by explicit `layout` / `wide` props rather than internal `platform.desktop` UI branching.
   - **macOS Desktop Shell (`src/desktop/`)**: `Window` + `Tray` (`nsh/desktop`), edge-to-edge `NSVisualEffectMaterial.sidebar` column, custom hidden `TitleBar` (`52pt`), floating Liquid Glass toolbar controls, `DataTable` views, and right-click context menus.
   - **iOS Mobile Shell (`src/mobile/`)**: Persistent per-tab `NavStack` / `NavPage` (`nsh/base`) stacks with native `headerLargeTitle` root pages, `ios.headerRightItems` trailing controls, native swipe-back / back transitions, pushed full-screen `YamlEditorPage` (`hidesBottomBarWhenPushed`), native `nsh/mobile` `TabBar` (`UITabBar` Liquid Glass) overlaid over safe-area-padded `Scroll`/`List` canvases, `BackHandler` integration, native UIKit `pageSheet` modals, and `Haptics.selection()` feedback.

## Motion Tokens (`src/ui/motion.ts`)

| Token | Duration | Usage |
| --- | --- | --- |
| `instant` | `120ms` | Hover washes, color/opacity micro-states |
| `fast` | `180ms` | Button press (`scale 0.97`), switch thumb slide, chevron rotation |
| `base` | `240ms` | Sidebar collapse/expand (`LayoutAnimation`), screen transition, segmented control lens |
| `slow` | `340ms` | Dialog / inspector entrance, toast HUD reveal |

## Motion Inventory

| Screen / Element | State Change | Tool & Tokens | Reduced Motion |
| --- | --- | --- | --- |
| All `Button` / `IconButton` | Hover & Press | `transition-transform duration-150 active:scale-(--press-scale)` + native `NSGlassEffectView` interactive bloom | Instant opacity press, no scale |
| `Switch` (`SwitchRow`) | Checked ↔ Unchecked | `transition-colors duration-150` track + `transition-transform duration-150` thumb | Instant snap |
| `SegmentedControl` & `TabBar` | Selection changes | `nsh/base` `Tabs` native sliding indicator pill (`base`) / iOS native `UITabBar` Liquid Glass lens + `Haptics.selection()` | Instant jump |
| iOS `More` Hub / `Profiles` Stack | Push, Back & Swipe-Back | `NavStack` + `NavPage` native UIKit `UINavigationController` slide & interactive swipe-back (`hidesBottomBarWhenPushed` on `YamlEditorPage`) | System Reduced Motion cross-dissolve |
| iOS `pageSheet` / `BottomSheet` | Open, drag & swipe-dismiss | Native UIKit `pageSheet` / `Sheet` interactive swipe-to-dismiss (`base`) | Instant dismiss |
| Mobile `List` (`Connections` / `Traffic` / `Logs`) | Pull-to-refresh & scroll | Native `UIRefreshControl` spinner + recycled scroll (`base`) | System default |
| macOS Sidebar | Collapse ↔ Expand | `LayoutAnimation.easeInEaseOut()` (`base`) | Instant toggle |
| Active Screen | Tab switch | `createMotion` subtle fade + 4pt rise (`fast`, ease-out) | Instant cross-fade (0pt) |
| Dashboard Throughput Chart | Live 1.5s telemetry | `nsh/base/plot` native Rust canvas redraw (no artificial pulse) | Identical (data-driven) |
| Proxies Policy Group | Expand ↔ Collapse | `LayoutAnimation.easeInEaseOut()` + chevron `transition-transform duration-200` | Instant toggle |
| Proxy Node Card | Hover & Select | `transition-colors duration-150` border/fill tint | Instant |
| Dialogs / Connection Inspector | Open / Close | `Dialog animation="fade"` + `createMotion` gentle scale `0.97 -> 1` & fade (`base`) | Fade only, no scale |
| Toast HUD Pill | Show / Dismiss | `createMotion` rise 8pt + fade (`fast`) | Fade only |
| Custom Proxy Providers List & Toggles | Add, Delete, Enable / Disable | `LayoutAnimation.easeInEaseOut()` (`base`) + `ToggleSwitch` native spring knob | Instant update |
| Custom Proxy Provider Modal | Open / Close, Source Kind Switch & Secret Mask Toggle | `ModalDialog` (`fade` / `pageSheet`) + `SegmentedControl` native spring pill + `LayoutAnimation.easeInEaseOut()` (`base`) | Instant swap, no scale |
| Custom Proxy Groups List & Toggles | Add, Delete, Reorder, Enable / Disable | `LayoutAnimation.easeInEaseOut()` (`base`) + `ToggleSwitch` native spring knob | Instant update |
| Custom Proxy Group Modal | Open / Close & Member Mode / Type Switch | `ModalDialog` (`fade` / `pageSheet`) + `SelectField` native popup/sheet + `LayoutAnimation.easeInEaseOut()` (`base`) | Instant swap, no scale |
| Config Page Section Strip | Switch between Profiles / Base / Proxy / Rule / Merge Plan | `SegmentedControl` native spring indicator pill (`base`) + `Haptics.selection()` | Instant jump |
| Custom Base Configs List & Editor | Create, Delete, Open YAML Editor | `LayoutAnimation.easeInEaseOut()` (`base`) + `ModalDialog` (`fade` / `pageSheet`) / iOS `NavStack` push | Instant update |
| 5-Section Merge Plan | Base single-select, section source toggles, Rule priority reorder, Reset Default | `transition-colors duration-150` (`instant`) + `ToggleSwitch` spring knob + `LayoutAnimation.easeInEaseOut()` (`base`) | Instant snap |
| Rule Provider Modal & Visual List | Form ↔ Batch YAML switcher, type toggle, parse/save into visual cards | `ModalDialog` (`fade` / `pageSheet`) + `SegmentedControl` native spring pill + `LayoutAnimation.easeInEaseOut()` (`base`) | Instant swap, no scale |
| Custom Rules Modal & Visual List | Form ↔ Batch YAML switcher, Rule Provider chip picker, Edit / Reorder / Delete | `ModalDialog` (`fade` / `pageSheet`) + `SegmentedControl` native spring pill + `transition-colors duration-150` + `LayoutAnimation.easeInEaseOut()` (`base`) | Instant swap, no scale |