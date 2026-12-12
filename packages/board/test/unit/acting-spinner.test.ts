import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTING_CLASS } from '../../src/app/components/ui/ActingSpinner.tsx';

/**
 * WHAT THE TWO INDICATORS PROMISE, HELD APART AT THE SOURCE.
 *
 * The regression this file guards is not that a spinner is missing — the
 * browser suite (`test/integration/spinner.browser.test.ts`) owns everything a
 * rendered page can show. It is that the two markers get UNIFIED: one class for
 * the button and the row alike passes every "is there a marker" assertion and
 * quietly makes every WORKING row promise a completion nothing measures. `isLive`
 * is `group === 'working'`, so such a row can pulse for hours with no known end.
 *
 * | Indicator          | Means                                | Lives for |
 * |--------------------|--------------------------------------|-----------|
 * | `ActivitySpinner`  | a process runs, end unknown          | hours     |
 * | Spinner on button  | an answer is coming                  | seconds   |
 *
 * This repo has no component-test seat — vitest runs `environment: 'node'`, with
 * no jsdom and no React Testing Library — so what a page renders is asserted in
 * a browser and what the SOURCE commits to is asserted here, by reading it.
 * Reading the file is the honest form of the question: the claim is about which
 * animation utility each component chose, and that is a fact about the source.
 *
 * FIELDS, NOT WHOLE FILES. Every assertion names the one thing it cares about,
 * so an unrelated edit in either component does not fail this suite.
 */
const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The component's CODE, with its prose removed.
 *
 * Comments are stripped because the questions below are about what the
 * component DOES, and these components carry long comments that discuss the
 * very things being asserted against — this file's first run failed on
 * `ActingSpinner`'s own paragraph explaining why it does not consult
 * `prefers-reduced-motion`. Asserting over prose would make a docstring able to
 * break the build, and worse, able to satisfy it.
 */
const src = (rel: string) =>
  fs.readFileSync(path.resolve(here, '../../src/app', rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

const SPINNER = src('components/ui/ActingSpinner.tsx');
// The row's marks live in `lib/agent-rows/marks.tsx`.
const AGENT_LIST = src('lib/agent-rows/marks.tsx');
// The row spinner's frames and its reduced-motion frame live in `index.css`.
const INDEX_CSS = fs.readFileSync(path.resolve(here, '../../src/app/index.css'), 'utf8');
const START_WORK = src('components/StartWorkButton.tsx');
const APPROVE = src('components/ApproveButton.tsx');

/**
 * The ROW's marker body — `ActivitySpinner`, the braille glyph a row shows in
 * its Status cell while a process runs on it.
 */
const rowMarkerBody = (): string => {
  const from = AGENT_LIST.indexOf('const ActivitySpinner =');
  expect(from).toBeGreaterThan(-1);
  return AGENT_LIST.slice(from, AGENT_LIST.indexOf('\n);', from));
};

describe('the two indicators are different markers making different claims', () => {
  it('the BUTTON spins — rotation, because a click ends', () => {
    expect(SPINNER).toMatch(/\banimate-spin\b/);
  });

  it('the ROW cycles braille frames from CSS and does not rotate', () => {
    const mark = rowMarkerBody();
    expect(mark).toMatch(/activity-spinner activity-spinner-\$\{pace\}/);
    expect(mark).not.toMatch(/\banimate-spin\b/);
    expect(INDEX_CSS).toMatch(/@keyframes activity-spinner\b/);
  });

  it('and neither borrows the other\'s test hook', () => {
    expect(SPINNER).toMatch(/data-acting-spinner/);
    expect(SPINNER).not.toMatch(/data-activity-spinner/);
    expect(rowMarkerBody()).toMatch(/data-activity-spinner/);
    expect(rowMarkerBody()).not.toMatch(/data-acting-spinner/);
  });
});

describe('motion-reduce stops the animation and keeps the marker', () => {
  it('the spinner suppresses MOTION, not itself', () => {
    // Both halves. Removing the element under reduced motion would take the
    // marker away with the movement, leaving a reader who prefers reduced
    // motion with LESS information rather than the same information held still.
    expect(SPINNER).toMatch(/motion-reduce:animate-none/);
  });

  it('and the marker is not rendered CONDITIONALLY on a motion query', () => {
    // The failure mode the rule above is written against: a component that
    // asked `prefers-reduced-motion` in JavaScript and returned nothing would
    // satisfy "no motion" and fail the reader it was meant to serve.
    expect(SPINNER).not.toMatch(/prefers-reduced-motion/);
    expect(SPINNER).not.toMatch(/matchMedia/);
  });

  it('the row stops its frames on a static glyph under reduced motion', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(INDEX_CSS);
    expect(reduced, 'no reduced-motion block in index.css').not.toBeNull();
    expect(reduced![1]).toMatch(/\.activity-spinner::before\s*\{[^}]*content: "⠿"[^}]*animation: none/);
    expect(rowMarkerBody()).not.toMatch(/prefers-reduced-motion|matchMedia/);
  });
});

describe('the marker is decoration, never the carrier', () => {
  it('the spinner is aria-hidden', () => {
    // The state is announced twice already — the label and `aria-busy`, both
    // landed in earlier waves. A third announcement is noise.
    expect(SPINNER).toMatch(/aria-hidden/);
  });

  it('both buttons keep their label change, and render the marker BESIDE it', () => {
    // Motion must never be the only carrier of a fact. The pairing that
    // matters: a marker rendered INSTEAD of the word passes every "is there a
    // spinner" assertion and leaves a screen reader with nothing.
    expect(START_WORK).toMatch(/'starting…'/);
    expect(APPROVE).toMatch(/'approving…'/);
    expect(START_WORK).toMatch(/\{starting && <ActingSpinner \/>\}/);
    expect(APPROVE).toMatch(/\{running && <ActingSpinner \/>\}/);
  });

  it('an IDLE button renders no marker — the render is guarded by the state', () => {
    // Trivial by construction, pinned so nobody later renders it
    // unconditionally: a spinner on every button says every button is acting.
    expect(START_WORK).not.toMatch(/^\s*<ActingSpinner \/>/m);
    expect(APPROVE).not.toMatch(/^\s*<ActingSpinner \/>/m);
  });
});

describe('the dimming keys off the same state as the label', () => {
  it('is applied on the in-flight state, not on a timer or a second derivation', () => {
    // `refusal` and `starting` are read once each and the dimming rides the
    // latter. Two derivations of one fact are how two gates start disagreeing —
    // the button would dim while its label said it was idle, or the reverse.
    expect(START_WORK).toMatch(new RegExp(`starting \\? \` \\$\\{ACTING_CLASS\\}\``));
    expect(APPROVE).toMatch(new RegExp(`running \\? \` \\$\\{ACTING_CLASS\\}\``));
  });

  it('and dims rather than hides — the label stays legible', () => {
    // A button faded to nothing loses the word, which is the carrier. Opacity
    // well above zero keeps the three channels — motion, text, contrast —
    // saying it once each rather than one of them cancelling another.
    const opacity = Number(ACTING_CLASS.replace('opacity-', ''));
    expect(opacity).toBeGreaterThan(30);
    expect(opacity).toBeLessThan(100);
  });
});
