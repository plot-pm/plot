import type { SliceState } from '@plot-pm/domain/rules/slice-states';

/** The class that colours each slice state in a bar, a legend swatch or a strip block. */
export const SEGMENT_CLASS: Readonly<Record<SliceState, string>> = {
  delivered: 'delivery-state-delivered',
  'at-a-gate': 'delivery-state-at-a-gate',
  'being-built': 'delivery-state-being-built',
  blocked: 'delivery-state-blocked',
  'not-started': 'delivery-state-not-started',
};
