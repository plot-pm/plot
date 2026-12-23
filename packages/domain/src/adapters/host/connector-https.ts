import http from 'node:http';
import https from 'node:https';

import type { HostRefusal, LimitObservation } from '../../ports/host.ts';

/** How long one request may take before it answers `failed`, in milliseconds. */
export const REQUEST_BOUND_MS = 30_000;

/** The proxy variables Node's agent reads, upper and lower case. */
const PROXY_VARS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'NO_PROXY', 'no_proxy'] as const;

/** What a connector answered. */
export interface ConnectorReply {
  /** The HTTP status. */
  readonly status: number;
  /** The response headers, names in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  /** The parsed JSON body, or the raw text where it is not JSON. */
  readonly body: unknown;
}

/** The outcome of one transport attempt: a reply, or why none came. */
export type Sent = { reply: ConnectorReply } | { error: string; timedOut: boolean };

/** One request, with everything the connector chooses already decided. */
export interface ConnectorCall {
  /** The full URL. `http:` is allowed, for a stub server. */
  readonly url: URL;
  /** The HTTP method. */
  readonly method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** The request headers, credentials included; the module reads and logs none of them. */
  readonly headers: Readonly<Record<string, string>>;
  /** The JSON body, where the request carries one. */
  readonly body?: unknown;
  /**
   * A form body, sent as `application/x-www-form-urlencoded`, for a token
   * endpoint's grant. It replaces `body`; a call that sets both sends the form.
   */
  readonly form?: Readonly<Record<string, string>>;
}

/** The seams the transport reads; every one has a production default. */
export interface ConnectorHttpsOptions {
  /** Reads the proxy variables; defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** The per-request bound; defaults to {@link REQUEST_BOUND_MS}. */
  boundMs?: number;
}

/** The one HTTPS request module every connector client builds on. */
export interface ConnectorHttps {
  /** The per-request bound in milliseconds. */
  readonly boundMs: number;
  /** Sends one request through the proxy agents under the bound. Never rejects. */
  send(call: ConnectorCall): Promise<Sent>;
}

/**
 * Reads an integer header.
 *
 * @param value - the header value, or undefined.
 * @returns the number, or null where the value is absent or not an integer.
 */
export const headerNumber = (value: string | undefined): number | null => {
  if (value === undefined || !/^-?\d+$/.test(value.trim())) return null;
  return Number(value.trim());
};

/**
 * Maps a `429` to the `throttled` refusal and reports it.
 *
 * A `Retry-After` header in whole seconds becomes `waitMs`; a `429` with none
 * carries no wait. Any other status answers null.
 *
 * @param reply - what the connector answered.
 * @param said - the connector's own message, kept verbatim.
 * @param observe - receives `throttled` where the status is `429`.
 * @returns the refusal, or null where the status is not `429`.
 */
export const throttledOf = (
  reply: ConnectorReply,
  said: string,
  observe?: (observed: LimitObservation) => void,
): HostRefusal | null => {
  if (reply.status !== 429) return null;
  observe?.('throttled');
  const retryAfter = headerNumber(reply.headers['retry-after']);
  return retryAfter === null ? { kind: 'throttled', said } : { kind: 'throttled', said, waitMs: retryAfter * 1000 };
};

/**
 * Builds the shared HTTPS transport.
 *
 * Each request goes through an agent built from `HTTPS_PROXY`, `HTTP_PROXY`
 * and `NO_PROXY`, and ends after the bound with the error `timeout`.
 *
 * @param options - the seams.
 * @returns the transport.
 */
export const connectorHttps = (options: ConnectorHttpsOptions = {}): ConnectorHttps => {
  const env = options.env ?? process.env;
  const boundMs = options.boundMs ?? REQUEST_BOUND_MS;

  const proxyEnv: Record<string, string> = {};
  for (const name of PROXY_VARS) {
    const value = env[name];
    if (value !== undefined && value !== '') proxyEnv[name] = value;
  }
  const agents = {
    'https:': new https.Agent({ proxyEnv }),
    'http:': new http.Agent({ proxyEnv }),
  };

  const send = (call: ConnectorCall): Promise<Sent> =>
    new Promise((resolve) => {
      const payload =
        call.form !== undefined
          ? new URLSearchParams(call.form).toString()
          : call.body === undefined
            ? undefined
            : JSON.stringify(call.body);
      const contentType = call.form !== undefined ? 'application/x-www-form-urlencoded' : 'application/json';
      const transport = call.url.protocol === 'http:' ? http : https;
      let settled = false;
      const finish = (sent: Sent): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(sent);
      };
      const req = transport.request(
        call.url,
        {
          method: call.method,
          agent: call.url.protocol === 'http:' ? agents['http:'] : agents['https:'],
          headers: {
            ...call.headers,
            ...(payload === undefined ? {} : { 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(payload) }),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('error', (error) => finish({ error: error.message, timedOut: false }));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let body: unknown = text;
            try {
              body = text === '' ? null : JSON.parse(text);
            } catch {
              body = text;
            }
            const headers: Record<string, string> = {};
            for (const [name, value] of Object.entries(res.headers)) {
              if (value !== undefined) headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
            }
            finish({ reply: { status: res.statusCode ?? 0, headers, body } });
          });
        },
      );
      const timer = setTimeout(() => {
        finish({ error: 'timeout', timedOut: true });
        req.destroy();
      }, boundMs);
      req.on('error', (error) => finish({ error: error.message, timedOut: false }));
      if (payload !== undefined) req.write(payload);
      req.end();
    });

  return { boundMs, send };
};
