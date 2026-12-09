import { panelDir } from './panel.js';

/**
 * The prompt that asks an unattended `/challenge-the-plan` for one blind
 * shape round on a fleetd-written Draft plan.
 *
 * @param input.planPath - the plan file, relative to the repository root.
 * @param input.branch - the plan PR's head branch the round is pushed to.
 * @param input.head - the plan PR head the round was started for.
 * @returns the prompt text.
 */
export const shapeRoundPrompt = (input: { readonly planPath: string; readonly branch: string; readonly head: string }): string => {
  const subject = input.planPath.replace(/^.*\//, '').replace(/\.md$/, '');
  return [
    `/challenge-the-plan ${input.planPath}`,
    '',
    `Run /challenge-the-plan on the plan at ${input.planPath}, unattended, and follow`,
    'the skill to its end. Its shape panel is the part this run exists for: the',
    `blind juror letter goes to \`${panelDir(subject)}/shape-r<N>-shape-and-slices.md\` and the`,
    `moderation to \`${panelDir(subject)}/shape-r<N>-panel.md\`, with N as the skill's`,
    '"The round number and the files" names it.',
    '',
    `This checkout is a detached worktree of \`${input.branch}\` at ${input.head}. Commit the`,
    `round and push it to \`${input.branch}\` (\`git push origin HEAD:${input.branch}\`), and to no other branch.`,
    'Act on no verdict: approve nothing, reject nothing, and change no `State:` line.',
    '',
  ].join('\n');
};
