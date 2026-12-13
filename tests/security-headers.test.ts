// Seam under test: the headers every response carries (ADR 0036). The gate exists
// because the deployed app sent none of them and nothing noticed — a header is
// invisible to every other test in this repo, so the only way it stays set is a
// unit test that reads the decision.
import { describe, expect, it } from 'vitest';

import nextConfig from '../next.config';
import {
  contentSecurityPolicy,
  isSecureRequest,
  securityHeaders,
} from '@/lib/security-headers';

describe('securityHeaders', () => {
  it('refuses to be framed, and refuses to be sniffed, on every response', () => {
    const headers = securityHeaders({ secure: false, development: false });

    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  });

  it('sends HSTS only when the browser reached us over TLS', () => {
    // A plain-HTTP response drops this header in the browser, and the till on the
    // shop's own LAN is plain HTTP — so sending it there would say nothing.
    expect(securityHeaders({ secure: false, development: false })).not.toHaveProperty(
      'Strict-Transport-Security',
    );

    expect(securityHeaders({ secure: true, development: false })['Strict-Transport-Security']).toBe(
      'max-age=31536000; includeSubDomains',
    );
  });

  it('stops the Next version from being announced', () => {
    // The header was the only thing the server said about itself, and the one
    // thing it owes a caller nothing about.
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

describe('contentSecurityPolicy', () => {
  const policy = contentSecurityPolicy({ secure: true, development: false });

  it('loads nothing from a host the app did not name', () => {
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(policy).toContain("form-action 'self'");
  });

  it('keeps the two doors the app already opens: Google and LINE', () => {
    expect(policy).toContain('script-src');
    expect(policy).toContain('https://accounts.google.com');
    expect(policy).toContain("frame-src https://accounts.google.com");
    expect(policy).toContain('https://api.line.me');
  });

  it("leaves React's refresh runtime its `eval` in dev, and only in dev", () => {
    // The production build evaluates nothing; a dev-only allowance that leaked
    // into the shipped policy would be the whole point of the header, given away.
    expect(policy).not.toContain("'unsafe-eval'");
    expect(contentSecurityPolicy({ secure: false, development: true })).toContain("'unsafe-eval'");
  });
});

describe('isSecureRequest', () => {
  it('believes a proxy that says the browser used https', () => {
    expect(isSecureRequest({ forwardedProto: 'https' })).toBe(true);
    expect(isSecureRequest({ forwardedProto: 'https, http' })).toBe(true);
    expect(isSecureRequest({ cfVisitor: '{"scheme":"https"}' })).toBe(true);
    expect(isSecureRequest({ encrypted: true })).toBe(true);
  });

  it('does not invent TLS from a plain request or a malformed proxy header', () => {
    expect(isSecureRequest({})).toBe(false);
    expect(isSecureRequest({ forwardedProto: 'http' })).toBe(false);
    expect(isSecureRequest({ cfVisitor: '{"scheme":"http"}' })).toBe(false);
    expect(isSecureRequest({ cfVisitor: 'not json' })).toBe(false);
  });
});
