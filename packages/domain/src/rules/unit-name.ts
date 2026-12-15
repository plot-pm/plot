/**
 * The systemd unit name a fleet label maps to.
 *
 * launchd keys a job by the label inside the plist; systemd keys a unit by its
 * filename, so each label needs its own filename.
 *
 * @concept unit-name
 */

/** The labels that were a fleet's default, newest first, and the unit name each one keeps. */
const DEFAULT_UNIT_NAMES: Readonly<Record<string, string>> = {
  'pm.plot.fleetd': 'plot-fleetd',
  'com.plot-pm.fleetd': 'plot-fleetd',
  'com.plot-pm.registryd': 'plot-registryd',
};

/** The label prefixes that carry a second repository's name, and the filename prefix each one gains. */
const NAMED_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ['pm.plot.fleetd.', 'plot-fleetd-'],
  ['com.plot-pm.fleetd.', 'plot-fleetd-'],
  ['com.plot-pm.registryd.', 'plot-registryd-'],
];

/** Keeps `A-Za-z0-9:_.-` and replaces every other byte of the UTF-8 encoding with `-`. */
const sanitised = (text: string): string =>
  Array.from(new TextEncoder().encode(text), (byte) =>
    /[A-Za-z0-9:_.-]/.test(String.fromCharCode(byte)) ? String.fromCharCode(byte) : '-',
  ).join('');

/**
 * Maps a fleet label to its systemd unit name.
 *
 * The three default labels keep their own names, so an install made under an
 * older default stays addressable: `pm.plot.fleetd` and `com.plot-pm.fleetd`
 * are both `plot-fleetd`, and `com.plot-pm.registryd` is `plot-registryd`. A
 * label under one of those prefixes loses it, has each byte systemd refuses in
 * a unit name replaced by `-`, and gains the matching `plot-fleetd-` or
 * `plot-registryd-` prefix. Any other label is filed under `plot-fleetd-`
 * whole.
 *
 * @param label - the fleet label.
 * @returns the unit name, without the `.service` suffix.
 */
export const unitNameFor = (label: string): string => {
  const kept = DEFAULT_UNIT_NAMES[label];
  if (kept !== undefined) return kept;
  const named = NAMED_PREFIXES.find(([prefix]) => label.startsWith(prefix));
  return named === undefined
    ? `plot-fleetd-${sanitised(label)}`
    : `${named[1]}${sanitised(label.slice(named[0].length))}`;
};
