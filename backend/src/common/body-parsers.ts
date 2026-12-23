import * as express from 'express';
import type { RequestHandler } from 'express';

// JSON bodies keep their 20 MB limit.
export const JSON_BODY_LIMIT = '20mb';
// Only the MCP OAuth token and revocation routes take a form-encoded body (RFC 6749,
// ai/oauth); the Entra sign-in returns in the query string, the public forms post
// JSON: a small limit is enough.
export const URLENCODED_BODY_LIMIT = '64kb';
// The /oauth routes take small JSON bodies too: the same limit applies.
export const OAUTH_JSON_BODY_LIMIT = URLENCODED_BODY_LIMIT;

type VerifyFn = (req: any, res: any, buffer: Buffer, encoding: string) => void;

/**
 * The JSON and form-encoded body parsers of the API, installed by main.ts
 * before Nest's own (Nest then leaves `jsonParser` / `urlencodedParser` alone).
 */
export function createBodyParsers(verify?: VerifyFn): RequestHandler[] {
  const json = express.json({ limit: JSON_BODY_LIMIT, ...(verify ? { verify } : {}) });
  const oauthJson = express.json({ limit: OAUTH_JSON_BODY_LIMIT, ...(verify ? { verify } : {}) });
  return [
    // Express matches routes in any letter case: so does this test.
    (req, res, next) => (/^\/oauth\//i.test(req.path) ? oauthJson : json)(req, res, next),
    express.urlencoded({ limit: URLENCODED_BODY_LIMIT, extended: false, ...(verify ? { verify } : {}) }),
  ];
}
