import { describe, expect, it } from 'vitest';
import { b64url, fromB64url, refusalWording } from '../../src/app/lib/passkey.js';

describe('the passkey page helpers', () => {
  it('words origin-not-local and appends the server\'s reason', () => {
    const words = refusalWording('origin-not-local', 'ssh -L 4173:localhost:4173 <machine>');
    expect(words).toMatch(/^Refused: the passkey works only on http:\/\/localhost/);
    expect(words).toContain('ssh -L 4173:localhost:4173');
  });

  it.each(['person-unproven', 'passkey-unregistered', 'passkey-refused', 'challenge-expired'])('words the refusal %s', (reason) => {
    expect(refusalWording(reason)).toMatch(/^Not approved/);
  });

  it('appends the failed check', () => {
    expect(refusalWording('passkey-refused', 'check: user-verified')).toContain('check: user-verified');
  });

  it('round-trips base64url', () => {
    const bytes = Uint8Array.from([251, 255, 0, 62, 63]);
    expect([...fromB64url(b64url(bytes.buffer))]).toEqual([...bytes]);
  });
});
