import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * `GET /api/board` ANSWERS FROM THE ESTATE THE PROCESS CHOSE (#1476 L1).
 *
 * The board payload carries no default-branch reading: the estate reads the
 * plans, and the route asks through the one estate the server chose.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));

describe('the board reads its estate', () => {
  it('`GET /api/board` asks through boardAnswer and boardQueryFor with the estate the server chose', () => {
    // `index.ts` binds a port on import, so the route is asserted on its
    // source, as `exit-when-idle.test.ts` asserts the idle guard.
    const src = fs.readFileSync(path.join(HERE, '../../src/server/index.ts'), 'utf8');
    const controller = fs.readFileSync(path.join(HERE, '../../src/server/controllers/board-answer.ts'), 'utf8');
    expect(src).toMatch(/boardAnswer\(opts, estate, HOST,/);
    expect(src).toMatch(/const estate = estateFromEnv\(opts\);/);
    expect(controller).toMatch(/boardState\(\{ \.\.\.boardQueryFor\(opts, estate\), tickets \}\)/);
  });

  it('the board payload has no defaultBranch reading', () => {
    const state = fs.readFileSync(path.join(HERE, '../../src/server/controllers/board-state.ts'), 'utf8');
    expect(state).not.toMatch(/defaultBranch\s*:/);
  });
});
