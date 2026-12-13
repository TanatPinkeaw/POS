# ADR 0036 — The browser is told what a page may load, and what it may not

**Status:** accepted (2026-12-13).

**Context.** A test of the running deployment looked at the response headers and found
none of the ones that matter. `/login`, an API refusal, a report export and the till's
own stylesheet all came back with the same set: `Vary`, `Link`, `Cache-Control`,
`Content-Type` — and `X-Powered-By: Next.js`, which is the one header that only helps
somebody deciding what to try next.

Nothing in the repo could have caught it. The CSP, framing and sniffing headers are not
part of any screen's markup, so `route:audit` (which reads HTML) and `route:audit`'s
cousins were all green, `npm run verify` was green, and every browser gate was green on
the same deployment. A missing header is invisible to everything except a request that
looks at the headers.

## Decisions

### 1. The custom server sets them, not the proxy

`proxy.ts` is the natural-looking place, and it is the wrong one. Its matcher
deliberately skips the API, `/realtime`, `/_next/static` and every path with a dot in
its last segment — that is what makes the guard cheap and what keeps an API refusal a
`401` instead of a redirect. Headers set there would therefore cover the pages and
nothing else: the report export, the receipt download, the service worker and the
socket's polling transport would all come back bare.

`src/server.ts` wraps the single listener every response goes through. One loop there
covers pages, API, static, the socket handshake and `307`s, and there is no path a later
change can quietly move out from under it. The decision itself lives in
`src/lib/security-headers.ts`, which is pure, so the policy is readable and testable
without a request.

### 2. A policy, with the allowances written down

`default-src 'self'`, and then what the app actually needs:

- `'unsafe-inline'` for scripts and styles. Next writes its hydration payload and its
  own `<style>` into the HTML; the alternative is a nonce threaded through every render,
  which is a change to every page rather than a header. Recorded here so the next person
  does not read it as an oversight.
- `https://accounts.google.com` in `script-src`, `frame-src` and `connect-src`: Google's
  sign-in button is its script, its iframe and its fetch (ADR 0020).
- `https://api.line.me` and `https://access.line.me` in `connect-src`: the LIFF SDK's own
  calls, which run from the customer's page (ADR 0032).
- `img-src ... https:` with no host. A product photo is a link the shop pastes
  (ADR 0014); there is no origin to name in advance.
- `'unsafe-eval'` in `script-src` **only** when `NODE_ENV !== 'production'`: React's
  refresh runtime evaluates strings, and the build does not. A dev allowance that leaked
  into the shipped policy would be the whole header, given away.

`frame-ancestors 'none'` and `X-Frame-Options: DENY` say the same thing to two
generations of browsers: nothing frames the till. No screen in this app is framed, and
the customer display is opened as its own page.

### 3. HSTS only on a connection that arrived over TLS

`Strict-Transport-Security: max-age=31536000; includeSubDomains` is set when the request
came over `https` — read from `request.socket.encrypted` for a direct TLS listener, from
the left-most `x-forwarded-proto` for nginx, and from Cloudflare's `cf-visitor` for the
tunnel. A browser drops this header on a plain-HTTP response, so sending it to the till
on the shop's LAN would say nothing; a forged `x-forwarded-proto` costs a client nothing
either, which is why the value is believed.

### 4. `X-Powered-By` is turned off

`poweredByHeader: false` in `next.config.ts` rather than a delete in the server: the
header is Next's, and the switch that owns it is Next's.

## What this gives up, and what it costs

- A CSP with `'unsafe-inline'` on scripts does not stop an injected inline script. It
  does stop one loaded from a host that is not on the list, and it closes `object-src`,
  `base-uri` and `frame-ancestors`. Raising it needs a nonce per response, which is a
  separate piece of work with a browser gate to prove it.
- A new feature that loads anything from a third origin now fails loudly in the browser
  instead of quietly working. That is the point, and it is also the cost: the origin has
  to be added to `contentSecurityPolicy` with the reason it is there.
- `img-src https:` is wide by construction. Narrowing it means the shop's photos come
  from a host the deployment knows, which is not what ADR 0014 decided.

## How it is held

`tests/security-headers.test.ts` reads the decision: framing and sniffing on every
response, HSTS only when the connection was secure, Google and LINE kept reachable, no
`'unsafe-eval'` in production, and `poweredByHeader` off. The browser gates
(`google:door`, `liff:door`, `shop:phone`, `offline:browser`) are what prove the policy
does not take a door away, because they load the pages in a real browser that enforces
it. `npm run server:check` still answers whether the process is serving the build that
carries the header.
