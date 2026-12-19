import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { ContextMenu as BaseContextMenu, Menu, MenuItem, MenuSeparator } from "nsh/base";
import { GLASS_INTERACTIVE } from "./Button";
import { Icon } from "./Icon";
import type { IconName } from "./Icon";

export type ContextMenuEntry =
  | {
      type: "item";
      id: string;
      label: string;
      icon?: IconName;
      destructive?: boolean;
      onSelect: () => void;
    }
  | {
      type: "separator";
      id: string;
    };

interface TableMenuState {
  seq: number;
  x: number;
  y: number;
  items: ContextMenuEntry[];
}

let menuSeq = 0;
const tableMenuState = signal<TableMenuState | null>(null);

export function openTableContextMenu(x: number, y: number, items: ContextMenuEntry[]) {
  if (items.length === 0) return;
  menuSeq += 1;
  tableMenuState.set({ seq: menuSeq, x, y, items });
}

export function closeTableContextMenu() {
  tableMenuState.set(null);
}

function renderEntries(entries: () => ContextMenuEntry[]) {
  return (
    <Each of={entries()} key={(e) => e.id}>
      {(entry) => (
        <If
          when={entry().type === "separator"}
          else={
            (() => {
              const item = entry() as Extract<ContextMenuEntry, { type: "item" }>;
              return (
                <MenuItem
                  destructive={item.destructive}
                  onSelect={item.onSelect}
                  class="group flex-row items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-[13px] text-foreground focus:bg-primary focus:text-primary-foreground data-destructive:text-destructive data-destructive:focus:bg-destructive data-destructive:focus:text-destructive-foreground"
                >
                  <If when={item.icon}>
                    {(iconName) => (
                      <Icon
                        name={iconName()}
                        size={13}
                        tone={item.destructive ? "destructive" : "muted"}
                      />
                    )}
                  </If>
                  <Text
                    class={`text-[13px] ${
                      item.destructive
                        ? "text-destructive group-focus:text-destructive-foreground"
                        : "text-foreground group-focus:text-primary-foreground"
                    }`}
                  >
                    {item.label}
                  </Text>
                </MenuItem>
              );
            })()
          }
        >
          <MenuSeparator class="my-1 h-[1px] bg-border" />
        </If>
      )}
    </Each>
  );
}

/**
 * Root-mounted Liquid Glass Context Menu anchored at exact pointer `(x, y)` coordinates
 * reported by `DataTable.onContextMenu`.
 */
export function TableContextMenu() {
  const activeList = () => {
    const cur = tableMenuState();
    return cur ? [cur] : [];
  };
  return (
    <Each of={activeList()} key={(s) => s.seq}>
      {(state) => (
        <View
          style={{
            position: "absolute",
            left: state().x,
            top: state().y,
            width: 1,
            height: 1,
            pointerEvents: "none",
          }}
        >
          <Menu
            open={true}
            onOpenChange={({ open }) => {
              if (!open && tableMenuState()?.seq === state().seq) {
                tableMenuState.set(null);
              }
            }}
            placement="bottom"
            align="start"
            offset={2}
            popupStyle={{ ...GLASS_INTERACTIVE, backdropFilter: "blur(24px)" }}
            popupClass="min-w-[200px] rounded-[14px] p-[5px] shadow-xl transition-all duration-150"
            popupStartingClass="opacity-0 scale-95"
            popupEndingClass="opacity-0 scale-95"
            backdropClass="bg-scrim"
            trigger={<View style={{ width: 1, height: 1 }} />}
          >
            {renderEntries(() => state().items)}
          </Menu>
        </View>
      )}
    </Each>
  );
}

/**
 * Liquid Glass Context Menu wrapper for regular list/sidebar rows (right-click on macOS,
 * long-press on iOS).
 */
export function RowContextMenu(props: {
  items: () => ContextMenuEntry[];
  trigger: JSX.Element;
}) {
  return (
    <BaseContextMenu
      popupStyle={{ ...GLASS_INTERACTIVE, backdropFilter: "blur(24px)" }}
      popupClass="min-w-[200px] rounded-[14px] p-[5px] shadow-xl transition-all duration-150"
      popupStartingClass="opacity-0 scale-95"
      popupEndingClass="opacity-0 scale-95"
      backdropClass="bg-scrim"
      trigger={props.trigger}
    >
      {renderEntries(props.items)}
    </BaseContextMenu>
  );
}

/**
 * Click-triggered Liquid Glass Dropdown Menu for compact toolbar and row overflow actions.
 */
export function DropdownMenu(props: {
  items: () => ContextMenuEntry[];
  trigger: JSX.Element;
  align?: "start" | "center" | "end";
}) {
  return (
    <Menu
      placement="bottom"
      align={props.align ?? "end"}
      offset={6}
      popupStyle={{ ...GLASS_INTERACTIVE, backdropFilter: "blur(24px)" }}
      popupClass="min-w-[180px] rounded-[14px] p-[5px] shadow-xl transition-all duration-150"
      popupStartingClass="opacity-0 scale-95"
      popupEndingClass="opacity-0 scale-95"
      backdropClass="bg-transparent"
      trigger={props.trigger}
    >
      {renderEntries(props.items)}
    </Menu>
  );
}