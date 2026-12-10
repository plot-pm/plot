import { z } from 'zod';

/**
 * The acts a controller sees a person perform and records as a `person` line.
 */
// plot-state: classification — one act a person performed through a
// controller. An act never transitions into another: each landed act writes
// its own line.
export const PersonActSchema = z.enum([
  'approve',
  'merge',
  'continue',
  'restart',
  'amend',
  'route-decide',
  'pr-hold',
  'pr-hold-lift',
  'edit-hold',
  'edit-hold-lift',
  'release-hold',
  'release-hold-lift',
]);
export type PersonAct = z.infer<typeof PersonActSchema>;

/** Why a text is not a valid person outcome. */
// plot-state: classification — one refusal of one decode or encode. A refusal
// never transitions into another: each call answers its own text.
export const PersonOutcomeRefusedSchema = z.enum(['unparseable', 'unknown-act', 'no-detail']);

/**
 * One `person` run-log line's outcome, decoded.
 *
 * `person` holds the act and its detail (a PR such as `#4050`, a branch, a
 * head or a plan); `refused` names why the text is not a valid person outcome.
 */
// plot-state: reading — a `person` line's outcome text, decoded on each read
//                       of the run log and never stored; `personOutcome` is
//                       the only parser and `encodePersonOutcome` the only writer.
export const PersonOutcomeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('person'), act: PersonActSchema, detail: z.string().min(1) }),
  z.object({ kind: z.literal('refused'), why: PersonOutcomeRefusedSchema }),
]);
export type PersonOutcome = z.infer<typeof PersonOutcomeSchema>;
export type PersonLineOutcome = Extract<PersonOutcome, { kind: 'person' }>;
export type PersonOutcomeRefusal = Extract<PersonOutcome, { kind: 'refused' }>;

/**
 * Decodes a `person` run-log line's outcome, `<act>: <detail>`.
 *
 * The text splits on its first `: `, so the detail may hold `:` and spaces.
 *
 * @param text - the line's outcome field.
 * @returns the act and detail, or `refused` with `unparseable` (no `: `),
 *   `unknown-act` or `no-detail` (an empty detail).
 */
export const personOutcome = (text: string): PersonOutcome => {
  const split = text.indexOf(': ');
  if (split === -1) return { kind: 'refused', why: 'unparseable' };
  const act = PersonActSchema.safeParse(text.slice(0, split));
  if (!act.success) return { kind: 'refused', why: 'unknown-act' };
  const detail = text.slice(split + 2);
  if (detail.trim() === '') return { kind: 'refused', why: 'no-detail' };
  return { kind: 'person', act: act.data, detail };
};

/**
 * Encodes a person's act as a `person` run-log line's outcome text, the
 * inverse of {@link personOutcome}.
 *
 * @param line - the act and its detail.
 * @returns the outcome text, or `refused` with `no-detail` for an empty
 *   detail and `unparseable` for a detail holding a line break.
 */
export const encodePersonOutcome = (line: Omit<PersonLineOutcome, 'kind'>): { kind: 'text'; text: string } | PersonOutcomeRefusal => {
  if (line.detail.trim() === '') return { kind: 'refused', why: 'no-detail' };
  if (/[\r\n]/.test(line.detail)) return { kind: 'refused', why: 'unparseable' };
  return { kind: 'text', text: `${line.act}: ${line.detail}` };
};
