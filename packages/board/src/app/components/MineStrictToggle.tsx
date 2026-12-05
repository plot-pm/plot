import type { MineStrictControl } from '@plot-pm/domain';

/**
 * The hide/show-unknown control beside «Mine». Renders `mineStrictControl()`'s
 * answer and decides nothing: a control with a `disabled` reason renders a
 * disabled button with the reason as its title, and does not call `onToggle`.
 */
export const MineStrictToggle = ({
  control,
  onToggle,
}: {
  control: MineStrictControl;
  onToggle: () => void;
}) => (
  <button
    type="button"
    data-mine-strict-toggle
    data-mine-strict-on={control.pressed ? '1' : '0'}
    aria-pressed={control.pressed}
    disabled={control.disabled != null}
    title={control.disabled ?? undefined}
    onClick={control.disabled != null ? undefined : onToggle}
    className="text-xs text-slate-500 underline decoration-dotted underline-offset-2 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline dark:text-slate-400 dark:hover:text-slate-200"
  >
    {control.label}
  </button>
);
