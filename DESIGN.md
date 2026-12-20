# Stranger Design System (Apple macOS 27 & iOS 27 HIG)

## Visual Thesis

Stranger follows Apple's Human Interface Guidelines for macOS 27 and iOS 27:

1. **Clear separation between Controls (Liquid Glass) and Content (Opaque Crisp Surfaces)**:
   - Navigation bars, floating toolbar controls, segmented controls, popovers, dialogs, and HUD toasts use native Apple Liquid Glass (`glassEffect: "regular"` / `"regular interactive"`), with **no opaque fills or fake borders painted over the glass**.
   - Content canvases (`background`: `#ffffff` / `#1e1e1e`) and grouped content containers (`card`: `#f5f5f7` / `#2c2c2e`) remain crisp, quiet, and solid for effortless data legibility.
   - macOS sidebar is an edge-to-edge native `NSVisualEffectMaterial.sidebar` (`behindWindow`) column separated by a 1px hairline, with solid `sidebar-primary` (`#007aff` / `#0a84ff`) active rows.
2. **100% Semantic Theme Tokens (`theme.json`)**:
   - All surfaces, text, borders, status tones (`success`, `warning`, `destructive`), and chart series (`chart-1`, `chart-2`) resolve through `theme.json`. Zero raw hex or palette utility classes appear in presentation TSX.
3. **Unified Monochrome Icon Family (`nsh-icon` + `nsh-icon-lucide` via `src/ui/Icon.tsx`)**:
   - Lucide vector icons with `1.75` stroke width rendered natively via `nsh-icon` in semantic `text-*` theme colors (plus native SF Symbols in iOS `TabBar` and `NavPage` header items). No Unicode characters or emoji are used as UI icons.
4. **4-Layer Dual-Platform Architecture (`src/store` + `src/features` -> `src/ui` + `src/components` -> `src/desktop` & `src/mobile` -> `App.tsx`)**:
   - **Shared Domain & Feature Controllers (`src/store/appStore.ts`, `src/api/native.ts`, `src/types.ts`, `src/features/*`)**: Platform-agnostic signals, lifecycle, polling, formatting, and controller logic (`create*Controller`) with zero JSX and zero platform UI shell imports.
   - **Reusable UI Primitives & Domain Components (`src/ui/`, `src/components/`)**: Parameterized purely by explicit `layout` / `wide` props rather than internal `platform.desktop` UI branching.
   - **macOS Desktop Shell (`src/desktop/`)**: `Window` + `Tray` (`nsh/desktop`), edge-to-edge `NSVisualEffectMaterial.sidebar` column with 5 primary pages (`Overview`, `Proxies`, `Traffic`, `Profiles`, `Settings`), custom hidden `TitleBar` (`52pt`), floating Liquid Glass mode & toggle controls, inline-action traffic/connections lists, and Liquid Glass dropdown & right-click context menus.
   - **iOS Mobile Shell (`src/mobile/`)**: 5 symmetric primary tabs (`Home`, `Proxies`, `Traffic`, `Profiles`, `Settings`) with persistent per-tab `NavStack` / `NavPage` (`nsh/base`) stacks, native `headerLargeTitle` root pages, `ios.headerRightItems` trailing status toggle, pushed full-screen `YamlEditorPage` (`hidesBottomBarWhenPushed`), native `nsh/mobile` `TabBar` (`UITabBar` Liquid Glass) overlaid over safe-area-padded `Scroll`/`List` canvases, native `nsh-system-controls` `SegmentedControl` (`UISegmentedControl` Liquid Glass) and `Switch` (`UISwitch` Liquid Glass), `BackHandler` integration, native UIKit `pageSheet` modals, and `Haptics.selection()` feedback.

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
| `Switch` (`SwitchRow`) | Checked ↔ Unchecked | iOS/Android native `nsh-system-controls` `Switch` (`UISwitch` Liquid Glass / Material 3); macOS custom spring + Liquid Glass lens | System Reduced Motion / Instant snap |
| `SegmentedControl` & `TabBar` | Selection changes | iOS native `nsh-system-controls` `SegmentedControl` (`UISegmentedControl` Liquid Glass) & `nsh/mobile` `TabBar` (`UITabBar`); macOS `nsh/base` `Tabs` spring pill | System Reduced Motion / Instant jump |
| iOS `Profiles` Stack | Push, Back & Swipe-Back | `NavStack` + `NavPage` native UIKit `UINavigationController` slide & interactive swipe-back (`hidesBottomBarWhenPushed` on `YamlEditorPage`) | System Reduced Motion cross-dissolve |
| iOS `pageSheet` / `BottomSheet` | Open, drag & swipe-dismiss | Native UIKit `pageSheet` / `Sheet` interactive swipe-to-dismiss (`base`) | Instant dismiss |
| Mobile `List` (`Traffic` / `Connections`) | Pull-to-refresh & scroll | Native `UIRefreshControl` spinner + recycled scroll (`base`) | System default |
| macOS Sidebar | Collapse ↔ Expand | `LayoutAnimation.easeInEaseOut()` (`base`) | Instant toggle |
| Active Screen | Tab switch | `createMotion` subtle fade + 4pt rise (`fast`, ease-out) | Instant cross-fade (0pt) |
| Settings Advanced Disclosure & Connection Row Detail | Expand ↔ Collapse | `LayoutAnimation.easeInEaseOut()` (`base`) | Instant toggle |
| Proxies Policy Group | Expand ↔ Collapse | `LayoutAnimation.easeInEaseOut()` + chevron `transition-transform duration-200` | Instant toggle |
| Proxy Node Card | Hover & Select | `transition-colors duration-150` border/fill tint | Instant |
| Dialogs / Probe Modal / Dropdown Menus | Open / Close | `Dialog animation="fade"` / `Menu` gentle scale `0.95 -> 1` & fade (`base`) | Fade only, no scale |
| Toast HUD Pill | Show / Dismiss | `createMotion` rise 8pt + fade (`fast`) | Fade only |
| Config Page Tab Strip | Switch between Profiles and Custom YAML | `SegmentedControl` native spring indicator pill (`base`) + `Haptics.selection()` | Instant jump |
| Profiles & Custom YAML Patch Lists | Activate profile, toggle / reorder / delete YAML patches, open YAML editor | `LayoutAnimation.easeInEaseOut()` (`base`) + `ToggleSwitch` native spring knob + `ModalDialog` / iOS `NavStack` push | Instant update |
