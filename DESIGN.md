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
4. **Adaptive Dual-Platform Ergonomics**:
   - **macOS**: Sidebar workspace + custom hidden `TitleBar` (52pt height, native traffic-light clearance) + floating Liquid Glass toolbar controls + Menu Bar Tray + full `DataTable` views.
   - **iPhone (iOS 27)**:
     - Safe-area top header + native `nsh/mobile` `TabBar` (`UITabBar` Liquid Glass with SF Symbols) overlaid at the bottom so scrollable canvases extend cleanly underneath (`contentStyle` bottom padding + `scrollbarInset`).
     - Native iOS "More" hub drill-down with leading `< More` back button (replacing cramped secondary segment strips).
     - Native UIKit `pageSheet` modals (`Dialog presentation="pageSheet" grabber closeOnSwipe`), bottom `Sheet` detail inspectors, and bottom-sheet `Select` with 48pt+ rows and safe-area bottom inset.
     - Mobile-first virtualized `List` card layouts for Connections, Traffic, and Logs (keeping `DataTable` on macOS).
     - 44pt+ iOS touch targets, `Haptics.selection()` feedback, and keyboard avoidance (`keyboardDismissMode="on-drag"`, `keyboardType`, `env(keyboard-inset-height)`).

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
| iOS `More` Hub ↔ Sub-screen | Drill-down & Back | `createEntranceMotion` subtle fade + 5pt rise (`fast`, ease-out) | Instant cross-fade (0pt) |
| iOS `pageSheet` / `BottomSheet` | Open, drag & swipe-dismiss | Native UIKit `pageSheet` / `Sheet` interactive swipe-to-dismiss (`base`) | Instant dismiss |
| Mobile `List` (`Connections` / `Traffic` / `Logs`) | Pull-to-refresh & scroll | Native `UIRefreshControl` spinner + recycled scroll (`base`) | System default |
| macOS Sidebar | Collapse ↔ Expand | `LayoutAnimation.easeInEaseOut()` (`base`) | Instant toggle |
| Active Screen | Tab switch | `createMotion` subtle fade + 4pt rise (`fast`, ease-out) | Instant cross-fade (0pt) |
| Dashboard Throughput Chart | Live 1.5s telemetry | `nsh/base/plot` native Rust canvas redraw (no artificial pulse) | Identical (data-driven) |
| Proxies Policy Group | Expand ↔ Collapse | `LayoutAnimation.easeInEaseOut()` + chevron `transition-transform duration-200` | Instant toggle |
| Proxy Node Card | Hover & Select | `transition-colors duration-150` border/fill tint | Instant |
| Dialogs / Connection Inspector | Open / Close | `Dialog animation="fade"` + `createMotion` gentle scale `0.97 -> 1` & fade (`base`) | Fade only, no scale |
| Toast HUD Pill | Show / Dismiss | `createMotion` rise 8pt + fade (`fast`) | Fade only |