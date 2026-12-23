import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTING_CLASS } from '../../src/app/components/ui/ActingSpinner.tsx';

/**
 * WHAT THE BUTTON'S MARKER PROMISES, READ AT THE SOURCE.
 *
 * The browser suite (`test/integration/spinner.browser.test.ts`) owns what a
 * rendered page shows. This file holds the source to the claim a button marker
 * makes: an answer is coming within seconds. So it rotates, stops its motion
 * under reduced motion, stays beside the label, and renders only in flight.
 *
 * This repo has no component-test seat — vitest runs `environment: 'node'`, with
 * no jsdom and no React Testing Library — so what a page renders is asserted in
 * a browser and what the SOURCE commits to is asserted here, by reading it.
 * Reading the file is the honest form of the question: the claim is about which
 * animation utility each component chose, and that is a fact about the source.
 *
 * FIELDS, NOT WHOLE FILES. Every assertion names the one thing it cares about,
 * so an unrelated edit in a component does not fail this suite.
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
const APPROVE = src('components/ApproveButton.tsx');

describe('the button marker is a rotation with its own test hook', () => {
  it('the BUTTON spins — rotation, because a click ends', () => {
    expect(SPINNER).toMatch(/\banimate-spin\b/);
  });

  it('and carries the acting hook, never the activity one', () => {
    expect(SPINNER).toMatch(/data-acting-spinner/);
    expect(SPINNER).not.toMatch(/data-activity-spinner/);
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
});

describe('the marker is decoration, never the carrier', () => {
  it('the spinner is aria-hidden', () => {
    // The state is announced twice already — the label and `aria-busy`, both
    // landed in earlier waves. A third announcement is noise.
    expect(SPINNER).toMatch(/aria-hidden/);
  });

  it('the button keeps its label change, and render the marker BESIDE it', () => {
    // Motion must never be the only carrier of a fact. The pairing that
    // matters: a marker rendered INSTEAD of the word passes every "is there a
    // spinner" assertion and leaves a screen reader with nothing.
    expect(APPROVE).toMatch(/'approving…'/);
    expect(APPROVE).toMatch(/\{running && <ActingSpinner \/>\}/);
  });

  it('an IDLE button renders no marker — the render is guarded by the state', () => {
    // Trivial by construction, pinned so nobody later renders it
    // unconditionally: a spinner on every button says every button is acting.
    expect(APPROVE).not.toMatch(/^\s*<ActingSpinner \/>/m);
  });
});

describe('the dimming keys off the same state as the label', () => {
  it('is applied on the in-flight state, not on a timer or a second derivation', () => {
    // `refusal` and `starting` are read once each and the dimming rides the
    // latter. Two derivations of one fact are how two gates start disagreeing —
    // the button would dim while its label said it was idle, or the reverse.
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
