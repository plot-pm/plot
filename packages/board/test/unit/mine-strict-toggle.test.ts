import { describe, it, expect, vi } from 'vitest';
import type { ReactElement } from 'react';
import { MINE_STRICT_MINE_OFF, type MineStrictControl } from '@plot-pm/domain';
import { MineStrictToggle } from '../../src/app/components/MineStrictToggle.tsx';

type ButtonProps = { disabled: boolean; title?: string; onClick?: () => void; children: string };

const press = (control: MineStrictControl) => {
  const onToggle = vi.fn();
  const button = MineStrictToggle({ control, onToggle }) as ReactElement<ButtonProps>;
  button.props.onClick?.();
  return { onToggle, props: button.props };
};

describe('MineStrictToggle renders the control it is given', () => {
  it('a disabled control, pressed, does not call onToggle', () => {
    const { onToggle, props } = press({ label: 'hide 2 unknown', pressed: false, unknownCount: 2, disabled: MINE_STRICT_MINE_OFF });
    expect(props.disabled).toBe(true);
    expect(props.title).toBe(MINE_STRICT_MINE_OFF);
    expect(props.children).toBe('hide 2 unknown');
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('an enabled control, pressed, calls onToggle once', () => {
    const { onToggle, props } = press({ label: 'show 2 unknown', pressed: true, unknownCount: 2, disabled: null });
    expect(props.disabled).toBe(false);
    expect(props.title).toBeUndefined();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
