import { describe, expect, it } from 'vitest';
// The nginx configuration of the web image and its Dockerfile, as text. The server block is a
// template: docker-entrypoint.sh replaces its port and API tokens when the container starts.
import defaultConf from '../../nginx/default.conf.template?raw';
import mainConf from '../../nginx/nginx.conf?raw';
import headersConf from '../../nginx/security-headers.conf?raw';
import dockerfile from '../../Dockerfile?raw';

// Rules for the web container's nginx configuration: every response of the app carries the CSP
// and the shared headers, API responses keep the API's own headers once each, the CSP only lets
// the app call its own API, and the hashed assets keep their cache rule.

const FRAGMENT = 'security-headers.conf';

function stripComments(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, ''))
    .join('\n');
}

type Block = { head: string; body: string };

/** Top-level `location` blocks of the server block, with their bodies (no nested blocks here). */
function locations(conf: string): Block[] {
  const text = stripComments(conf);
  const result: Block[] = [];
  const pattern = /\blocation\b([^{]*)\{/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    let depth = 1;
    let index = pattern.lastIndex;
    while (depth > 0 && index < text.length) {
      if (text[index] === '{') depth += 1;
      if (text[index] === '}') depth -= 1;
      index += 1;
    }
    result.push({ head: match[1].trim(), body: text.slice(pattern.lastIndex, index - 1) });
  }
  return result;
}

/** Directives of the server block itself, outside its locations. */
function serverLevel(conf: string): string {
  let text = stripComments(conf);
  for (const block of locations(conf)) text = text.replace(block.body, '');
  return text;
}

function directives(body: string, name: string): string[] {
  return body
    .split(';')
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter((part) => part === name || part.startsWith(`${name} `));
}

/** One nginx time directive, in seconds. A bare number is seconds. Missing or repeated is null. */
function nginxSeconds(body: string, name: string): number | null {
  const found = directives(body, name);
  if (found.length !== 1) return null;
  const match = /^(\d+)(ms|s|m|h|d)?$/.exec(found[0].slice(name.length).trim());
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2] ?? 's';
  const factor: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400 };
  return amount * factor[unit];
}

/** Every directive of a configuration, the first one of a block included, whitespace collapsed. */
function everyDirective(conf: string): string[] {
  return stripComments(conf)
    .split(/[;{}]/)
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
}

const includesFragment = (body: string) => directives(body, 'include').includes(`include ${FRAGMENT}`);

const headerDirectives = directives(stripComments(headersConf), 'add_header');
const fragmentHeaders = headerDirectives.map((line) => line.split(' ')[1]);

const cspValue = (() => {
  const match = /set \$csp "([^"]*)"/.exec(stripComments(defaultConf));
  return match ? match[1] : '';
})();

describe('web container nginx configuration', () => {
  const blocks = locations(defaultConf);

  it('finds the locations of default.conf', () => {
    expect(blocks.map((block) => block.head)).toEqual(
      expect.arrayContaining(['/api/', '= /index.html', '^~ /assets/', '/']),
    );
  });

  it('sets the shared headers on every response, error responses included', () => {
    expect(fragmentHeaders).toEqual([
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Permissions-Policy',
      'X-Frame-Options',
    ]);
    for (const line of headerDirectives) expect(line.endsWith(' always')).toBe(true);
    expect(headersConf).toContain('X-Content-Type-Options "nosniff"');
    expect(headersConf).toContain('Referrer-Policy "strict-origin-when-cross-origin"');
    expect(headersConf).toContain('Permissions-Policy "camera=(), microphone=(), geolocation=()"');
    expect(headersConf).toContain('X-Frame-Options $x_frame_options');
  });

  it('denies framing of the MCP consent screen only, keeping same-origin framing elsewhere', () => {
    const text = stripComments(defaultConf);
    expect(text).toContain(`map $request_uri $frame_ancestors { ~^/oauth/authorize(\\?|$) "'none'"; default "'self'"; }`);
    expect(text).toContain('map $request_uri $x_frame_options { ~^/oauth/authorize(\\?|$) "DENY"; default "SAMEORIGIN"; }');
    expect(cspValue).toContain('frame-ancestors $frame_ancestors;');
    const pattern = /^\/oauth\/authorize(\?|$)/;
    expect(pattern.test('/oauth/authorize?client_id=x')).toBe(true);
    expect(pattern.test('/oauth/authorize')).toBe(true);
    expect(pattern.test('/oauth/authorizeX')).toBe(false);
    expect(pattern.test('/settings')).toBe(false);
  });

  it('leaves clipboard access and HTTPS pinning to others', () => {
    // The app copies to the clipboard; HSTS belongs to the TLS proxy in front of the container.
    expect(stripComments(headersConf)).not.toMatch(/clipboard/i);
    expect(stripComments(defaultConf + headersConf)).not.toMatch(/Strict-Transport-Security/i);
  });

  it('hides the nginx version', () => {
    expect(directives(serverLevel(defaultConf), 'server_tokens')).toEqual(['server_tokens off']);
  });

  it('gives every location headers of its own, so none inherits the server-level set', () => {
    // A location without any add_header inherits the app's CSP and shared headers from the
    // server level: on /api/ that would add a second CSP next to the API's own.
    expect(includesFragment(serverLevel(defaultConf))).toBe(true);
    for (const block of blocks) {
      const own = directives(block.body, 'add_header').length > 0 || includesFragment(block.body);
      expect({ location: block.head, ownHeaders: own }).toEqual({ location: block.head, ownHeaders: true });
    }
  });

  it('sends the CSP and the shared headers in every location that serves the app', () => {
    for (const block of blocks) {
      if (directives(block.body, 'proxy_pass').length > 0) continue;
      expect({
        location: block.head,
        includes: includesFragment(block.body),
        headers: directives(block.body, 'add_header'),
      }).toEqual({
        location: block.head,
        includes: true,
        headers: expect.arrayContaining(['add_header Content-Security-Policy $csp always']),
      });
    }
  });

  it('passes the API headers through and adds only Permissions-Policy on proxied responses', () => {
    const proxied = blocks.filter((block) => directives(block.body, 'proxy_pass').length > 0);
    expect(proxied.map((block) => block.head)).toContain('/api/');
    const permissionsPolicy = headerDirectives.find((line) => line.startsWith('add_header Permissions-Policy '));
    expect(permissionsPolicy).toBeDefined();
    for (const block of proxied) {
      // The API sets its own CSP and shared headers: nginx neither hides nor repeats them.
      expect({
        location: block.head,
        headers: directives(block.body, 'add_header'),
        includes: directives(block.body, 'include'),
        hidden: directives(block.body, 'proxy_hide_header'),
      }).toEqual({ location: block.head, headers: [permissionsPolicy], includes: [], hidden: [] });
    }
  });

  it('keeps the proxied API locations open for at least 300 seconds', () => {
    // nginx waits 60 s by default, then returns 504. Bulk writes may hold a statement for
    // 2 minutes and a directory sync may keep the request open for several minutes. The
    // cloud host proxy waits 300 s (infra/nginx/host/prod.conf). OAuth discovery answers
    // at once and is not one of these locations.
    const heads = ['/api/', '~ ^/api/(spend-items|budget-lines)/budget-file/(preflight|import)$'];
    for (const head of heads) {
      const block = blocks.find((candidate) => candidate.head === head);
      const read = block ? nginxSeconds(block.body, 'proxy_read_timeout') : null;
      const send = block ? nginxSeconds(block.body, 'proxy_send_timeout') : null;
      expect({
        location: head,
        readSeconds: read,
        sendSeconds: send,
        readLongEnough: read !== null && read >= 300,
        sendLongEnough: send !== null && send >= 300,
      }).toEqual({
        location: head,
        readSeconds: read,
        sendSeconds: send,
        readLongEnough: true,
        sendLongEnough: true,
      });
    }
  });

  it('only lets the app connect to its own site and to the API origin set at build time', () => {
    const connectSrc = cspValue
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('connect-src'));
    expect(connectSrc).toBe("connect-src 'self'__KANAP_API_ORIGIN__");
    for (const source of (connectSrc ?? '').split(/\s+/).slice(1)) {
      expect(['https:', 'http:', '*', 'wss:', 'ws:']).not.toContain(source);
    }
    // The Dockerfile replaces the placeholder in the copied configuration and checks it is gone.
    expect(dockerfile).toContain('s#__KANAP_API_ORIGIN__#${origin}#g');
    expect(dockerfile).toContain("! grep -q '__KANAP_API_ORIGIN__' \"$conf\"");
  });

  it('shows pictures of the site, embedded ones, and those the app read itself, from nowhere else', () => {
    // blob: a picture read with the person's session, then shown (the assistant's attachments).
    const imgSrc = cspValue.split(';').map((part) => part.trim()).find((part) => part.startsWith('img-src'));
    expect(imgSrc).toBe("img-src 'self' data: blob:");
  });

  it('builds the image whatever VITE_API_URL holds, with the former connect-src as fallback', () => {
    // An absolute URL whose host cannot be read, or a placeholder left in place, gives
    // connect-src 'self' https: with a notice in the build output.
    expect(dockerfile).toContain('origin=" https:"');
    expect(dockerfile).toContain('s#__KANAP_API_ORIGIN__# https:#g');
    expect(dockerfile).not.toMatch(/\bexit 1\b/);
  });

  it('ships the shared headers file where the include finds it', () => {
    expect(dockerfile).toContain('COPY --chmod=0644 nginx/default.conf.template /etc/nginx/default.conf.template');
    expect(dockerfile).toContain(`COPY nginx/${FRAGMENT} /etc/nginx/${FRAGMENT}`);
  });

  it('takes the port and the API address from two tokens only, replaced as text at start', () => {
    const text = stripComments(defaultConf);
    expect(everyDirective(defaultConf).filter((part) => part.startsWith('listen '))).toEqual(['listen __KANAP_WEB_PORT__']);
    const proxyPasses = blocks.flatMap((block) => directives(block.body, 'proxy_pass'));
    expect(proxyPasses).toEqual([
      // The final slash strips /api from the path sent to the API.
      'proxy_pass http://__KANAP_API_UPSTREAM__/',
      'proxy_pass http://__KANAP_API_UPSTREAM__',
      'proxy_pass http://__KANAP_API_UPSTREAM__',
    ]);
    // No address left in the template, and no nginx variable in proxy_pass: nginx resolves the
    // API name once, at start, and needs no resolver.
    expect(text).not.toMatch(/api:8080/);
    for (const line of proxyPasses) expect(line).not.toContain('$');
    expect([...new Set(text.match(/__KANAP_[A-Z_]+__/g))].sort()).toEqual([
      '__KANAP_API_ORIGIN__',
      '__KANAP_API_UPSTREAM__',
      '__KANAP_WEB_PORT__',
    ]);
  });

  it('runs the image as a numeric non-root user, through its own start-up script', () => {
    const runtime = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));
    // Numeric: Kubernetes checks runAsNonRoot only on a numeric user.
    expect(runtime.match(/^USER .*$/gm)).toEqual(['USER 101:101']);
    expect(runtime).toContain('ENTRYPOINT ["/docker-entrypoint.sh"]');
    expect(runtime).not.toMatch(/^CMD /m);
    expect(runtime).toContain('COPY --chmod=0755 nginx/docker-entrypoint.sh /docker-entrypoint.sh');
    expect(runtime).toContain('COPY --chmod=0644 nginx/nginx.conf /etc/nginx/nginx.conf');
    // The build steps run as root, before the USER line.
    expect(runtime.lastIndexOf('\nRUN ')).toBeLessThan(runtime.indexOf('\nUSER '));
    expect(runtime).toContain('EXPOSE 80');
  });

  it('writes nothing outside /tmp', () => {
    const all = everyDirective(mainConf + '\n' + defaultConf);
    const named = (name: string) => all.filter((part) => part.startsWith(`${name} `));
    const temps = ['client_body_temp_path', 'proxy_temp_path', 'fastcgi_temp_path', 'uwsgi_temp_path', 'scgi_temp_path'];
    for (const name of temps) expect(named(name)).toEqual([expect.stringMatching(new RegExp(`^${name} /tmp/nginx/`))]);
    expect(named('pid')).toEqual(['pid /tmp/nginx/nginx.pid']);
    expect(named('error_log')).toEqual(['error_log /dev/stderr notice']);
    for (const line of named('access_log')) expect(line).toMatch(/^access_log (off|\/dev\/stdout\b)/);
    for (const name of ['lock_file', 'proxy_cache_path', 'fastcgi_cache_path', 'client_body_in_file_only']) {
      expect(named(name)).toEqual([]);
    }
    // The user line and the server block come from the start-up script, under /tmp/nginx.
    expect(named('user')).toEqual([]);
    expect(named('include')).toEqual(
      expect.arrayContaining(['include /tmp/nginx/user.conf', 'include /tmp/nginx/default.conf', 'include /etc/nginx/mime.types']),
    );
  });

  it('keeps the values of the base image configuration', () => {
    const text = stripComments(mainConf);
    expect(directives(text, 'worker_processes')).toEqual(['worker_processes auto']);
    expect(text).toMatch(/worker_connections\s+1024;/);
    expect(directives(text, 'default_type')).toEqual(['default_type application/octet-stream']);
    expect(directives(text, 'sendfile')).toEqual(['sendfile on']);
    expect(directives(text, 'keepalive_timeout')).toEqual(['keepalive_timeout 65']);
    expect(text).toMatch(/access_log\s+\/dev\/stdout\s+main;/);
  });

  it('marks hashed assets immutable on successful responses only', () => {
    const immutable = blocks.flatMap((block) =>
      directives(block.body, 'add_header').filter((line) => line.startsWith('add_header Cache-Control') && line.includes('immutable')),
    );
    expect(immutable.length).toBeGreaterThan(0);
    for (const line of immutable) expect(line.endsWith(' always')).toBe(false);
  });

  it('passes the browser scheme and the client address to the API', () => {
    const text = stripComments(defaultConf);
    expect(text).toMatch(
      /map \$http_x_forwarded_proto \$forwarded_proto \{\s*default \$http_x_forwarded_proto;\s*'' \$scheme;\s*\}/,
    );
    expect(text).toMatch(
      /map \$http_x_forwarded_for \$forwarded_for \{\s*default \$http_x_forwarded_for;\s*'' \$remote_addr;\s*\}/,
    );
    const api = blocks.find((block) => block.head === '/api/');
    expect(api && directives(api.body, 'proxy_set_header')).toEqual(
      expect.arrayContaining(['proxy_set_header X-Forwarded-Proto $forwarded_proto']),
    );
    // Every location that relays to the API sends the address of the client: the list a proxy in
    // front of this container sent, as it is, or the address of the connection. Extending the list
    // here ($proxy_add_x_forwarded_for) would shift by one the entry the API reads
    // (backend/src/common/client-address.ts) and count every request under the proxy of the site.
    const proxied = blocks.filter((block) => directives(block.body, 'proxy_pass').length > 0);
    expect(proxied.length).toBe(3);
    for (const block of proxied) {
      expect(directives(block.body, 'proxy_set_header')).toContain('proxy_set_header X-Forwarded-For $forwarded_for');
    }
    expect(text).not.toMatch(/\$proxy_add_x_forwarded_for/);
  });
});
