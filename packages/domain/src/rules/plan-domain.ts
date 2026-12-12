/**
 * The domain record an O plan carries: the `- **Domain expert:**` line in
 * `## Status`, and the `### Domain examples` section under `## Design`.
 *
 * @concept plan-shape
 */
import { maskCode, planLineRegions } from './plan-shape.ts';

/** What {@link planDomain} reads from a plan. */
export interface PlanDomain {
  /** The domain expert as written; `''` where the line is absent, empty or a placeholder. */
  readonly expert: string;
  /** Whether `### Domain examples` under `## Design` holds a Gherkin `Scenario:` line or an example table row. */
  readonly examples: boolean;
}

/** A line whose key is `domain expert`, in the spellings `- **Domain expert:**`, `* Domain expert:` and `**Domain expert**:`. Match it against a masked line. */
export const DOMAIN_EXPERT_LINE = /^[ \t]*[-*]?[ \t]*\**domain[ \t]+expert[:*]/i;

const FENCE = /^[ \t]*(```|~~~)/;
const SCENARIO = /^[ \t]*scenario( outline)?:/i;
const TABLE_ROW = /^[ \t]*\|.*\|[ \t]*$/;
const TABLE_RULE = /^[ \t]*\|[ \t:|-]*\|[ \t]*$/;

/**
 * Reads a `Domain expert:` value: an HTML comment, an empty value and a
 * `<placeholder>` read as `''`.
 */
const expertOf = (line: string): string => {
  const value = line
    .slice(line.indexOf(':') + 1)
    .replace(/^\**[ \t]*/, '')
    .replace(/<!--.*?(-->|$)/g, '')
    .trim();
  return /^<[^>]*>$/.test(value) ? '' : value;
};

/**
 * Reads a plan's domain expert and whether it holds domain examples.
 *
 * The expert is the first domain expert line in `## Status`; a line that only
 * quotes the key in inline code is not read. The examples are read only from
 * the lines of a `### Domain examples` heading under `## Design`, up to the next
 * `###` or `##` heading. A heading inside a fenced code block is not a heading;
 * a `Scenario:` line inside a fenced code block of that section counts. A table
 * row counts unless it is a separator row such as `|---|---|`.
 *
 * @param text - the plan's text.
 * @returns the expert, `''` where none is named, and whether examples exist.
 *   Never throws.
 */
export const planDomain = (text: string): PlanDomain => {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  const regions = planLineRegions(text);
  const at = lines.findIndex((line, i) => regions[i] === 'status' && DOMAIN_EXPERT_LINE.test(maskCode(line)));
  const expert = at < 0 ? '' : expertOf(lines[at]!);

  let fenced = false;
  let design = false;
  let section = false;
  let examples = false;
  for (const line of lines) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced) {
      const h2 = /^##[ \t]+(.*?)[ \t]*$/.exec(line);
      if (h2) {
        design = h2[1]!.toLowerCase() === 'design';
        section = false;
        continue;
      }
      const h3 = /^###[ \t]+(.*?)[ \t]*$/.exec(line);
      if (h3) {
        section = design && h3[1]!.toLowerCase() === 'domain examples';
        continue;
      }
    }
    if (section && (SCENARIO.test(line) || (TABLE_ROW.test(line) && !TABLE_RULE.test(line)))) examples = true;
  }
  return { expert, examples };
};
