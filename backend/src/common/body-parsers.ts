import * as express from 'express';
import type { Request, RequestHandler } from 'express';
import * as jwt from 'jsonwebtoken';
import { ISSUED_TOKEN_ALGORITHMS } from '../auth/jwt-algorithms';
import { accessTokenVerifyKey } from '../auth/jwt-key';

/** The JSON body of a route that is not listed below: forms, settings, lists of identifiers. */
export const JSON_BODY_LIMIT = '1mb';
/** The JSON body of the routes listed below. */
export const LARGE_JSON_BODY_LIMIT = '20mb';
// Only the MCP OAuth token and revocation routes take a form-encoded body (RFC 6749,
// ai/oauth); the Entra sign-in returns in the query string, the public forms post
// JSON: a small limit is enough.
export const URLENCODED_BODY_LIMIT = '64kb';
// The /oauth routes take small JSON bodies too: the same limit applies.
export const OAUTH_JSON_BODY_LIMIT = URLENCODED_BODY_LIMIT;

/**
 * The routes, by first segment, whose JSON body may pass `JSON_BODY_LIMIT`:
 * - those that write rich text (rich-text-fields.inventory.ts). A text stored before inline images
 *   became attachments may still carry them, several megabytes, and saving it again is accepted.
 *   `budget-lines` and `spend-items` are there for the tasks created from a line;
 * - `export`: the document an editor sends to be converted (up to a million characters);
 * - `portfolio`: also the planning scenarios, up to 10,000 entries per list;
 * - `interfaces`: also the batches of changes;
 * - `ai/chat`: a message to the assistant, whose length has no limit.
 * Files are uploads (`multipart/form-data`), which these parsers leave alone. Every route of the list
 * needs a signed-in person.
 */
export const LARGE_JSON_ROUTES =
  /^\/(?:ai\/chat|applications|assets|budget-lines|connections|contracts|export|incidents|interfaces|knowledge|locations|portfolio|spend-items|tasks)(?:\/|$)/i;

/** The route whose signature is checked over the bytes received (Stripe's has its own parser, http-app.ts). */
const SIGNED_JSON_ROUTE = /^\/discovery-call\/calcom\/?$/i;

type VerifyFn = (req: any, res: any, buffer: Buffer, encoding: string) => void;

/**
 * Whether the request carries an access token this application signed. Its end does not matter here:
 * a session that ended while the person was typing gets the 401 the page renews it on.
 */
function carriesAccessToken(req: Request): boolean {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return false;
  try {
    jwt.verify(header.slice('Bearer '.length), accessTokenVerifyKey(), { algorithms: [...ISSUED_TOKEN_ALGORITHMS], ignoreExpiration: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * The JSON and form-encoded body parsers of the API, installed by main.ts
 * before Nest's own (Nest then leaves `jsonParser` / `urlencodedParser` alone).
 * A compressed body is refused (415): no client of the API sends one. `keepRawBody` runs on the
 * route that checks a signature only. A body for a route of `LARGE_JSON_ROUTES` is read only with
 * an access token: without one JwtAuthGuard answers 401, whatever the body.
 */
export function createBodyParsers(keepRawBody?: VerifyFn): RequestHandler[] {
  const json = express.json({ limit: JSON_BODY_LIMIT, inflate: false });
  const largeJson = express.json({ limit: LARGE_JSON_BODY_LIMIT, inflate: false });
  const oauthJson = express.json({ limit: OAUTH_JSON_BODY_LIMIT, inflate: false });
  const signedJson = express.json({ limit: JSON_BODY_LIMIT, inflate: false, ...(keepRawBody ? { verify: keepRawBody } : {}) });
  // Nest adds its own parser (100 KB, compressed bodies read) unless one of this name is installed.
  function jsonParser(...[req, res, next]: Parameters<RequestHandler>): void {
    // Express matches routes in any letter case: so do these tests.
    if (/^\/oauth\//i.test(req.path)) return oauthJson(req, res, next);
    if (SIGNED_JSON_ROUTE.test(req.path)) return signedJson(req, res, next);
    if (!LARGE_JSON_ROUTES.test(req.path)) return json(req, res, next);
    return carriesAccessToken(req) ? largeJson(req, res, next) : next();
  }
  return [
    jsonParser,
    express.urlencoded({ limit: URLENCODED_BODY_LIMIT, extended: false, inflate: false }),
  ];
}
