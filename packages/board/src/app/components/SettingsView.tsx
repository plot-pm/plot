import { useEffect, useState } from 'react';
import { passkeySettings, type PasskeyRegistration } from '@plot-pm/domain/rules/passkey-settings';
import { issueEnrolment, readRegistration, registerPasskey, removePasskey } from '../lib/passkey-client.ts';

/**
 * The board's settings: passkey registration, its state, its one action, and the removal of a declared
 * origin's passkey.
 *
 * The domain decides every word and the action label (`passkeySettings`); this
 * component renders the answer and runs the registration flow. A page on an
 * origin that carries no passkey shows the notice and no controls.
 */
export const SettingsView = ({ held, onRegistration, onClose }: {
  held: PasskeyRegistration | null;
  onRegistration: (next: PasskeyRegistration | null) => void;
  onClose: () => void;
}) => {
  const shown = passkeySettings(held, typeof window === 'undefined' ? '' : window.location.origin);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');

  useEffect(() => {
    void readRegistration().then(onRegistration);
  }, [onRegistration]);

  const run = async () => {
    if (busy || held === null) return;
    setBusy(true);
    setMessage('');
    try {
      setMessage(await registerPasskey(held, shown.replaceProof, shown.code?.state === 'enabled' ? code : undefined));
      setCode('');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      onRegistration(await readRegistration());
    }
  };

  const enrol = async (origin: string) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      setMessage(await issueEnrolment(origin));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (origin: string) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      setMessage(await removePasskey(origin));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      onRegistration(await readRegistration());
    }
  };

  return (
    <section aria-label="Settings" data-testid="settings-view" className="max-w-2xl space-y-3 text-sm">
      <div className="flex items-center gap-3">
        <h2 className="text-base font-semibold">Settings</h2>
        <button type="button" onClick={onClose} className="rounded border px-2 py-1">
          Close
        </button>
      </div>
      <h3 className="font-medium">Passkey</h3>
      {shown.notice ? (
        <p data-testid="passkey-origin-notice">{shown.notice}</p>
      ) : (
        <>
          <p data-testid="passkey-registration">{shown.line}</p>
          {shown.credential && <p className="font-mono text-xs">Credential {shown.credential}</p>}
          {shown.code && (
            <label className="flex items-center gap-2" title={shown.code.reason}>
              Enrolment code
              <input
                data-testid="passkey-enrolment-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={shown.code.state === 'disabled'}
                title={shown.code.reason}
                className="rounded border px-2 py-1 font-mono text-xs"
              />
            </label>
          )}
          {shown.action && (
            <button type="button" disabled={busy} onClick={() => void run()} className="rounded border px-2 py-1">
              {shown.action}
            </button>
          )}
          {shown.lostKey && <p data-testid="passkey-lost-key" className="text-xs">{shown.lostKey}</p>}
          {shown.enrol.map((b) => (
            <button
              key={b.origin}
              type="button"
              data-testid="passkey-enrol"
              disabled={busy || b.state === 'disabled'}
              title={b.reason}
              onClick={() => void enrol(b.origin)}
              className="block rounded border px-2 py-1"
            >
              Issue an enrolment code for {b.origin}
            </button>
          ))}
          {shown.remove.map((b) => (
            <button
              key={b.origin}
              type="button"
              data-testid="passkey-remove"
              disabled={busy || b.state === 'disabled'}
              title={b.reason}
              onClick={() => void remove(b.origin)}
              className="block rounded border px-2 py-1"
            >
              Remove the passkey for {b.origin}
            </button>
          ))}
        </>
      )}
      {message && <p data-testid="passkey-message">{message}</p>}
    </section>
  );
};
