/**
 * Why a passkey action cannot complete on the board's origin.
 *
 * The passkey verifies on `http://localhost:<port>`, the board's own port on its own machine, and on
 * each declared `https://` origin that carries a passkey of its own (`passkeyOrigins`).
 *
 * @param origin - the origin the board page runs on, as `location.origin` reads it, or the request's
 * `Origin` header; absent reads as not local.
 * @param port - the board's port, as `GET /api/passkey` answers it; absent reads as not local.
 * @param origins - the declared origins that carry a passkey, as `GET /api/passkey` answers them;
 * absent reads as none.
 * @returns `null` where `origin` is `http://localhost:<port>` or one of `origins`, else the reason. A
 * read port names the local board and an SSH tunnel to it; an unread port says so.
 */
export const passkeyOriginReason = (
  origin: string | undefined,
  port: number | undefined,
  origins: readonly string[] = [],
): string | null => {
  if (origin !== undefined && origins.includes(origin)) return null;
  if (port === undefined || !Number.isInteger(port) || port < 1) {
    return 'the passkey works only on http://localhost:<port> of the board\'s machine, and the board has not answered its port yet';
  }
  const local = `http://localhost:${port}`;
  if (origin === local) return null;
  return `the passkey works only on ${local} of the board's machine: open ${local} there, or tunnel with ssh -L ${port}:localhost:${port} <machine> and open ${local}`;
};

/** The server's `GET /api/passkey` answer. */
export interface PasskeyRegistration {
  registered: boolean;
  credentialId?: string;
  registeredAt?: string;
  /** The board's port, the one the passkey's origin `http://localhost:<port>` names. */
  port?: number;
  /** The relying party id of the asked origin, `null` where that origin carries no passkey. */
  rpId?: string | null;
  /** The declared `https://` origins that carry a passkey of their own. */
  origins?: string[];
  /** The declared origins among `origins` that hold a stored credential. */
  registeredOrigins?: string[];
}

/** A control's state: enabled, or disabled with the reason. */
export interface PasskeyControl {
  readonly state: 'enabled' | 'disabled';
  readonly reason: string;
}

/** The button that issues an enrolment code for one declared origin. */
export interface EnrolmentButton extends PasskeyControl {
  /** The declared origin the code lets register. */
  readonly origin: string;
}

/** The button that removes the stored credential of one declared origin. */
export interface RemoveButton extends PasskeyControl {
  /** The declared origin whose credential the button removes. */
  readonly origin: string;
}

/** What the settings view and the header gear show about passkey registration. */
export interface PasskeySettings {
  /** The registration line; empty while the page is not on the registration host. */
  line: string;
  /** The label of the one action, or `null` while no action is offered. */
  action: 'Register' | 'Replace' | null;
  /** The shortened credential id, or `null` where none is shown. */
  credential: string | null;
  /** Whether the gear carries its marker. */
  marker: boolean;
  /** The notice shown in place of the controls, or `null` on an origin that carries a passkey. */
  notice: string | null;
  /** The enrolment code field beside the action, or `null` while no action is offered. */
  code: PasskeyControl | null;
  /** One button per declared origin that carries a passkey, issuing that origin's enrolment code. */
  enrol: EnrolmentButton[];
  /**
   * What a Replace sends as its proof: `code` where the enrolment code proves the person, `assertion`
   * where the registered credential must sign, `null` while the action is not Replace.
   */
  replaceProof: 'code' | 'assertion' | null;
  /** One button per declared origin that holds a stored credential, removing that credential. */
  remove: RemoveButton[];
  /**
   * The way out where the `localhost` credential is lost: a sentence that names the terminal command
   * that removes it, shown under Replace. `null` unless the action is Replace with an assertion as its proof.
   */
  lostKey: string | null;
}

/** The command that removes the `localhost` credential, run in the board's repository on its machine. */
export const PASSKEY_REMOVE_COMMAND = 'node skills/plot/scripts/board/plot-ask.mjs passkey-remove';

/** The {@link PasskeySettings.lostKey} sentence. */
export const LOST_KEY_HINT = `No browser on this machine holds the registered passkey? Run ${PASSKEY_REMOVE_COMMAND} in the board's repository on its machine. It removes the localhost passkey only, and the next Register here needs no proof, so register a new passkey at once.`;

const SHORT_ID = 12;

/**
 * Decides what the settings view shows about passkey registration.
 *
 * @param held - the server's answer, or `null` while the read has not finished or has failed.
 * @param origin - `location.origin`.
 * @returns the registration line, the action label, the shortened credential id, the gear marker, the notice,
 * the enrolment code field and the enrolment buttons.
 * `null` answers a pending line, no action and no marker, because an unread answer is not an unregistered one.
 * An origin other than `http://localhost:<held.port>` and `held.origins` answers {@link passkeyOriginReason}'s
 * reason as the notice, no action and no marker. Only `registered: false` sets the marker.
 * On a declared origin the code field is enabled and every enrolment button is disabled, because only
 * `http://localhost:<port>` issues a code; on `http://localhost:<port>` the reverse holds.
 * A Replace on a declared origin takes the enrolment code as its proof (`replaceProof: 'code'`); on
 * `http://localhost:<port>` it takes an assertion from the registered credential.
 * One remove button stands for each origin in both `held.registeredOrigins` and `held.origins`: enabled on
 * `http://localhost:<port>`, disabled with the reason on a declared origin.
 * `lostKey` holds {@link LOST_KEY_HINT} only where the action is Replace on `http://localhost:<port>`, where a lost
 * credential leaves no proof to give; it is `null` everywhere else.
 * A credential id longer than 12 characters is cut to its first 12 followed by `…`.
 * `registeredAt` is shown in the reader's local time; a value that does not parse is shown as given.
 */
export const passkeySettings = (held: PasskeyRegistration | null, origin: string): PasskeySettings => {
  if (held === null) {
    return { line: 'Reading the registered passkey…', action: null, credential: null, marker: false, notice: null, code: null, enrol: [], replaceProof: null, remove: [], lostKey: null };
  }
  const origins = held.origins ?? [];
  const away = passkeyOriginReason(origin, held.port, origins);
  if (away !== null) return { line: '', action: null, credential: null, marker: false, notice: away, code: null, enrol: [], replaceProof: null, remove: [], lostKey: null };
  const local = `http://localhost:${held.port}`;
  const remote = origins.includes(origin);
  const code: PasskeyControl = remote
    ? { state: 'enabled', reason: `the single-use enrolment code issued on ${local} of the board's machine, valid 120 s` }
    : { state: 'disabled', reason: `a registration on ${local} needs no enrolment code` };
  const enrol = origins.map((o): EnrolmentButton => remote
    ? { origin: o, state: 'disabled', reason: `only ${local} on the board's machine issues an enrolment code` }
    : { origin: o, state: 'enabled', reason: `issues a single-use code, valid 120 s, that lets ${o} register its own passkey` });
  const remove = (held.registeredOrigins ?? []).filter((o) => origins.includes(o)).map((o): RemoveButton => remote
    ? { origin: o, state: 'disabled', reason: `only ${local} on the board's machine removes a passkey` }
    : { origin: o, state: 'enabled', reason: `deletes the passkey stored for ${o}; every other passkey stays` });
  if (!held.registered) {
    return { line: 'No passkey registered', action: 'Register', credential: null, marker: true, notice: null, code, enrol, replaceProof: null, remove, lostKey: null };
  }
  const id = held.credentialId ?? '';
  const at = held.registeredAt ? new Date(held.registeredAt) : null;
  const when = at && !Number.isNaN(at.getTime()) ? at.toLocaleString() : (held.registeredAt ?? 'an unknown time');
  return {
    line: `Passkey registered on ${when}`,
    action: 'Replace',
    credential: id.length > SHORT_ID ? `${id.slice(0, SHORT_ID)}…` : id,
    marker: false,
    notice: null,
    code,
    enrol,
    replaceProof: remote ? 'code' : 'assertion',
    lostKey: remote ? null : LOST_KEY_HINT,
    remove,
  };
};
