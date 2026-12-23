import path from 'node:path';

import type { Refs } from '@plot-pm/domain';
import { panelDir } from '@plot-pm/domain/rules/panel';
import { shapeReadingAt, type ShapeReading } from '@plot-pm/domain/rules/shape-reading';

/** A plan's shape reading at one revision, or the read that failed. */
export type ShapeReadingLoad =
  | { readonly read: 'read'; readonly reading: ShapeReading }
  | { readonly read: 'unaskable'; readonly what: string; readonly reason?: string };

/**
 * Reads a plan's shape letters from one revision: the plan text and its panel
 * directory `.plot/panels/<plan basename>/` are both read at `ref`, so the
 * author letter and the juror letter come from one tree.
 *
 * @param ctx - the refs port.
 * @param ref - the revision the caller reads the plan from: the plan PR's head
 *   for a `Review: pr` Draft, else `origin/<main>` or the checkout's commit.
 * @param planFile - the plan's path relative to the repository root.
 * @returns the reading from {@link shapeReadingAt}, or `unaskable` naming the
 *   path where git could not read the plan, list the panel directory, or show
 *   one of its files. An empty or missing panel directory reads as no juror
 *   file, never as a failure.
 */
export const shapeReadingFrom = async (ctx: { readonly refs: Pick<Refs, 'showFile' | 'listBlobs'> }, ref: string, planFile: string): Promise<ShapeReadingLoad> => {
  const planText = await ctx.refs.showFile(ref, planFile);
  if (!planText.ok) return { read: 'unaskable', what: `${ref}:${planFile}`, reason: planText.reason };
  const dir = panelDir(path.posix.basename(planFile, '.md'));
  const listed = await ctx.refs.listBlobs(ref, dir);
  if (!listed.ok) return { read: 'unaskable', what: `${ref}:${dir}`, reason: listed.reason };
  const names = listed.value
    .filter((blob) => blob.mode !== '120000' && path.posix.dirname(blob.path) === dir)
    .map((blob) => blob.path);
  const files: { name: string; text: string }[] = [];
  for (const name of names) {
    const shown = await ctx.refs.showFile(ref, name);
    if (!shown.ok) return { read: 'unaskable', what: `${ref}:${name}`, reason: shown.reason };
    files.push({ name: path.posix.basename(name), text: shown.value });
  }
  return { read: 'read', reading: shapeReadingAt(planText.value, files) };
};
