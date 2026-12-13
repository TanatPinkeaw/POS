/**
 * The headers every response carries — ADR 0036.
 *
 * The deployed app sent none of them. A browser was free to guess a response's
 * type, another site was free to frame the till, and the only statement the
 * server made about itself was `X-Powered-By: Next.js`. This module is the one
 * place that decides those headers, and it is pure so the decision can be read
 * and tested without a server.
 *
 * **Why the custom server sets them and `proxy.ts` does not.** The proxy's
 * matcher skips the API, the websocket, `/_next/static` and every path with a
 * dot in its last segment — that is the point of it. Headers set there would
 * therefore cover the pages and nothing else: the report export, the till's
 * bundle and the service worker would come back bare. `src/server.ts` wraps the
 * single listener every response goes through, so there is one place to add a
 * header and no path that can drift out from under it.
 *
 * **Why the CSP allows what it allows.** Next writes its hydration payload and
 * its own `<style>` into the HTML, so `'unsafe-inline'` is the price of not
 * threading a nonce through every render — recorded here rather than discovered
 * later by whoever wonders why it is there. The two external origins are doors
 * the app already has: Google's button script and its iframe (`accounts.google.com`,
 * ADR 0020), and the LINE APIs the LIFF entry calls (ADR 0032). `img-src` keeps
 * `https:` because a product photo is a pasted link to wherever the shop keeps
 * its pictures (ADR 0014) — there is no host to name in advance.
 *
 * Pure: no `node:` imports, so a test can call it without a request.
 */

/** What the socket and the proxy in front of it say about the connection. */
export interface RequestTransport {
  /** `x-forwarded-proto`, as a proxy writes it — possibly a comma-separated list. */
  readonly forwardedProto?: string | null | undefined;
  /** `cf-visitor`, which Cloudflare writes as `{"scheme":"https"}`. */
  readonly cfVisitor?: string | null | undefined;
  /** `request.socket.encrypted`, true only for a direct TLS connection. */
  readonly encrypted?: boolean | undefined;
}

/** One year, the value HSTS is normally pinned to. */
const HSTS_MAX_AGE_SECONDS = 31_536_000;

/**
 * Where in the chain the browser's own connection ended.
 *
 * `x-forwarded-proto` is read from the left because every proxy prepends itself
 * and the left-most value is the browser's leg. A spoofed header cannot hurt
 * here: a browser ignores `Strict-Transport-Security` that arrives over plain
 * HTTP, so the worst a forged value does is send a header that is dropped.
 */
export function isSecureRequest(transport: RequestTransport): boolean {
  if (transport.encrypted === true) {
    return true;
  }

  const forwarded = transport.forwardedProto?.split(',')[0]?.trim().toLowerCase();
  if (forwarded === 'https') {
    return true;
  }

  const visitor = transport.cfVisitor;
  if (visitor) {
    try {
      const parsed: unknown = JSON.parse(visitor);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        (parsed as { scheme?: unknown }).scheme === 'https'
      ) {
        return true;
      }
    } catch {
      // A malformed `cf-visitor` is not a reason to refuse the response.
    }
  }

  return false;
}

/** What the caller knows about the request being answered. */
export interface HeaderContext {
  /** The browser reached us over TLS, directly or through the tunnel. */
  readonly secure: boolean;
  /** `next dev`: React's refresh runtime needs `eval`, the production build does not. */
  readonly development: boolean;
}

/**
 * The policy, as one string.
 *
 * Order is the order CSP is written in by hand: what may run, what may be
 * framed, what may be connected to, then the directives that close things.
 */
export function contentSecurityPolicy(context: HeaderContext): string {
  const script = ["'self'", "'unsafe-inline'", 'https://accounts.google.com'];
  if (context.development) {
    // The dev server's hot reloader evaluates strings; the built app does not.
    script.push("'unsafe-eval'");
  }

  const directives = [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    // A pasted photo can live on any host (ADR 0014); a `data:` or `blob:` URL is
    // what the share sheet and the receipt picture hand the browser (ADR 0034).
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    // The socket is same-origin, but `'self'` does not cover `ws:` in every
    // browser this app runs on, so both schemes are named.
    "connect-src 'self' ws: wss: https://accounts.google.com https://api.line.me https://access.line.me",
    // Google's button is an iframe it creates inside our page.
    'frame-src https://accounts.google.com',
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  return directives.join('; ');
}

/** Every header a response carries, in the order they are set. */
export function securityHeaders(context: HeaderContext): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Security-Policy': contentSecurityPolicy(context),
    // The CSP directive above is the one modern browsers obey; this is the same
    // refusal for the ones that never learned it.
    'X-Frame-Options': 'DENY',
    // A report export and a receipt are downloads with a content type the server
    // chose. Without this, a browser may decide the file knows better.
    'X-Content-Type-Options': 'nosniff',
  };

  if (context.secure) {
    // Sent only for a request that arrived over TLS: a browser drops this header
    // on a plain-HTTP response, and the till on the shop's LAN is plain HTTP.
    headers['Strict-Transport-Security'] = `max-age=${HSTS_MAX_AGE_SECONDS}; includeSubDomains`;
  }

  return headers;
}
