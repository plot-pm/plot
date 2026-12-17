import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ItemsMenuView, MenuItem } from '../lib/menu-items.ts';

/** The class an enabled item's link or button wears. */
export const ITEM_LINK = 'text-xs font-medium text-blue-600 hover:underline dark:text-blue-400';

/**
 * Renders one row's `⋯` and its popup from a menu view of kind `items`.
 *
 * The cell renders at a fixed width whether or not it holds a trigger, so the `⋯` sits at the same x on every row.
 * The trigger renders only where `view.trigger` is `'enabled'`, and it is never disabled. Each item renders as a
 * `menuitem` carrying `data-menu-item`: an enabled item renders `render(item)`, and a disabled item renders its label
 * with `aria-disabled` and its reason as `data-menu-reason` and as visible text.
 *
 * @param view - The menu a row's facts answered. Any other kind renders the empty cell.
 * @param trigger - The data attribute the trigger carries (its value is the attribute's value) and its accessible label.
 * @param render - The control for an enabled item, or `null` for a label alone.
 */
export const ItemMenu = <A extends string>({
  view,
  trigger,
  render,
}: {
  view: ItemsMenuView<A> | { kind: 'row' | 'branches' };
  trigger: { label: string } & Record<`data-${string}`, string>;
  render: (item: MenuItem<A>) => ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  // Close on Escape and on a click outside the popup. The click listener runs on CAPTURE, so a panel an item
  // opens has to be mounted by the row: this menu unmounts before a bubbled click from inside it fires.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e: MouseEvent) => {
      if (menu.current && e.target instanceof Node && menu.current.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onDown, true);
    };
  }, [open]);
  const items = view.kind === 'items' && view.trigger === 'enabled' ? view.items : [];
  const { label, ...attrs } = trigger;
  return (
    <div data-row-menu className="relative w-5 shrink-0 text-right" onClick={(e) => e.stopPropagation()}>
      {items.length > 0 && (
        <button
          type="button"
          {...attrs}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={label}
          title={label}
          onClick={() => setOpen((v) => !v)}
          className="-my-1 -mr-0.5 inline-flex h-6 w-6 items-center justify-center rounded text-xs leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          ⋯
        </button>
      )}
      {open && items.length > 0 && (
        <div
          role="menu"
          ref={menu}
          className="absolute right-0 z-10 mt-1 min-w-max max-w-[18rem] rounded-md border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {items.map((item) => {
            const control = item.enabled ? render(item) : null;
            return item.enabled && control !== null ? (
              <div key={item.action} role="menuitem" data-menu-item={item.action} className="px-2 py-1 text-left">
                {control}
              </div>
            ) : (
              <div
                key={item.action}
                role="menuitem"
                aria-disabled="true"
                data-menu-item={item.action}
                data-menu-reason={item.reason ?? ''}
                className="px-2 py-1 text-left text-xs text-slate-400 dark:text-slate-500"
              >
                <span className="font-medium">{item.label}</span>
                {item.reason && <span className="block whitespace-normal text-[11px]">{item.reason}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
