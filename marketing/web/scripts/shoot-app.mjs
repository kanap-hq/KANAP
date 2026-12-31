#!/usr/bin/env node
/**
 * Authenticated app screenshot runner (puppeteer-core + system chromium).
 *
 * Logs into a KANAP tenant and captures product pages, for blog and feature
 * screenshots. Unlike shoot.mjs (marketing site), this needs a real session.
 *
 * Usage:
 *   APP_EMAIL=you@example.com APP_PASSWORD=... node scripts/shoot-app.mjs \
 *     --base https://fromage.dev.kanap.net --out public/screenshots/blog
 *
 *   node scripts/shoot-app.mjs chargeback-global chargeback-company
 *   node scripts/shoot-app.mjs --all
 *   node scripts/shoot-app.mjs --inspect-fixed        # debug floating elements
 *
 * Output defaults to 2000x1050 CSS px at deviceScaleFactor 2 (4000x2100 PNG).
 * Site and blog standard (Fried, 2026-10-10, frames 2026-10-25): --lang en and a
 * 1920 x 1080 PNG, English UI whatever the page language. Each shot picks its frame
 * (see FRAME_SET): the smallest window that still shows its whole subject (no
 * column, section or text cut that the caption talks about) with KANAP's layout
 * intact. Compare candidates with --frames 1920,1600,1440,1280, then set `frame`.
 *
 * Requirements:
 *   - chromium at /usr/bin/chromium (override with CHROMIUM_PATH)
 *   - APP_EMAIL / APP_PASSWORD in the environment (never committed)
 */

import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
const args = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf('--' + name);
  return i === -1 ? def : args[i + 1];
};
const has = (name) => args.includes('--' + name);

const BASE = flag('base', 'https://fromage.dev.kanap.net');
const OUT_DIR = resolve(flag('out', 'public/screenshots/blog'));
const THEME = flag('theme', 'light');
const WIDTH = Number(flag('width', 2000));
const HEIGHT = Number(flag('height', 1050));
const SCALE = Number(flag('scale', 2)); // 1 for the site standard: 1920 x 1080 window, 1920 px PNG
// Frame (Fried, 2026-10-25): every site and blog shot is a 1920 x 1080 PNG, but each
// shot picks the browser window that reads best: 1920, 1600, 1440 or 1280 CSS px
// wide, zoomed to fill 1920 px. Never below 1280: KANAP switches to its compact
// layout. A shot sets `frame: 1600` in its definition; --frame forces one for the
// run; --frames 1920,1600,1280 shoots each candidate as name@1600.png to compare.
const FRAME_SET = [1920, 1600, 1440, 1280];
const FRAME = Number(flag('frame', 0));
const FRAMES = (flag('frames', '') || '').split(',').map(Number).filter(Boolean);
for (const f of [FRAME, ...FRAMES].filter(Boolean)) {
  if (!FRAME_SET.includes(f)) {
    console.error(`frame ${f} is not one of ${FRAME_SET.join(', ')}`);
    process.exit(2);
  }
}
const frameViewport = (frame) => ({ width: frame, height: Math.round((frame * 1080) / 1920), deviceScaleFactor: 1920 / frame });
const EMAIL = process.env.APP_EMAIL;
const PASSWORD = process.env.APP_PASSWORD;

// Sample data used by the shot definitions (Fromage demo tenant).
const ALLOC_ITEM_ID = 'BL-2'; // SAP S/4HANA Maintenance, Headcount (refs resolve in the URL)
const ANALYTICS_ITEM_ID = 'BL-120'; // Data Center Refresh, a CAPEX line with Cost pool, IT tower, Purpose and Priority set
const COMPANY_NAME = 'Fromage & Co SA';
const LANG = flag('lang', ''); // UI language override, e.g. fr
// Budget demo data (Fromage & Co fixture, reloaded 2026-10-13).
const STAFFING_ITEM_ID = flag('staffing-item', 'BL-91'); // Contractor · E-commerce front-end developer · BOU-100
const SAAS_ITEM_ID = 'BL-4'; // Salesforce (Sales + Service Cloud), account 612100
// Budget lines filter used by the budget articles: the two software accounts.
const SOFTWARE_ACCOUNTS = ['612100 - SaaS Subscriptions', '612200 - Software Licenses'];
// Analytics dimensions kept out of the shots (customer-specific names).
// Report filter controls to leave out of the shot, by label (local test dimensions):
// --hide "Dimension A,Dimension B".
const HIDDEN_DIMENSIONS = (flag('hide', '') || '').split(',').map((s) => s.trim()).filter(Boolean);

if (!EMAIL || !PASSWORD) {
  console.error('APP_EMAIL and APP_PASSWORD are required (never hardcode them).');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Dashboard widgets load independently; wait until the last skeleton is gone.
const waitForWidgets = (page) =>
  page
    .waitForFunction(() => !document.querySelector('.MuiSkeleton-root'), { timeout: 45000 })
    .catch(() => {});

// Click the first element matching `selector` whose text is exactly `text`.
const clickText = async (page, selector, text) => {
  for (const el of await page.$$(selector)) {
    if ((await el.evaluate((n) => n.textContent?.trim() || '')) === text) {
      await el.click();
      return true;
    }
  }
  console.warn(`'${text}' not found in ${selector}`);
  return false;
};

// Column chooser by wanted state (the defaults changed with the 26.12 grid: tick or untick only when it differs).
const setColumns = async (page, { on = [], off = [] }) => {
  // The column choice carries over from one run to the next: start from the defaults.
  if (await clickText(page, 'button', 'Reset columns')) await sleep(1000);
  await clickText(page, 'button', 'Choose columns');
  await page.waitForSelector('.MuiPopover-paper', { timeout: 10000 });
  const want = (label, state) => page.evaluateHandle((l, st) => {
    const lab = [...document.querySelectorAll('.MuiPopover-paper label')].find((n) => n.textContent.trim() === l);
    return lab && lab.querySelector('input').checked !== st ? lab : null;
  }, label, state);
  for (const [labels, state] of [[on, true], [off, false]]) {
    for (const label of labels) {
      const el = (await want(label, state)).asElement();
      if (el) await el.click(); else console.warn(`column '${label}': already ${state ? 'shown' : 'hidden'} or missing`);
    }
  }
  await page.keyboard.press('Escape');
  await sleep(800);
};

// The demo tenant was reloaded: the SAP contract id is no longer fixed, open it from the contracts list.
const openSapContract = async (page) => {
  await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
  await sleep(1000);
  const cell = (await page.$$('xpath/.//div[contains(@class,"ag-cell") and normalize-space(.)="SAP Maintenance & Support"]'))[0];
  if (!cell) throw new Error('SAP Maintenance & Support not in the contracts list');
  await cell.click();
  await page.waitForFunction(() => /Without a decision/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
};

// MUI select placed after a plain text label (report and operations forms);
// `nth` picks a later select in the same group (e.g. the Columns pairs).
const pickSelect = async (page, label, option, nth = 1) => {
  const [select] = await page.$$(`xpath/.//*[normalize-space(text())="${label}"]/following::*[contains(@class,"MuiSelect-select")][${nth}]`);
  if (!select) return console.warn(`select '${label}' not found`);
  await select.click();
  await page.waitForSelector('li[role="option"]', { timeout: 10000 });
  await sleep(400); // let the menu finish opening, or the click lands on a neighbour
  if (!(await clickText(page, 'li[role="option"]', option))) await page.keyboard.press('Escape');
  await sleep(800);
  const shown = await select.evaluate((n) => n.textContent?.trim());
  if (shown !== option) console.warn(`select '${label}' shows '${shown}', not '${option}'`);
};

// The dev build shows a "dev · main of ..." chip in the top bar: leave it out of the shot.
const hideDevBadge = (page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('header *, [class*="MuiChip"], [class*="MuiAppBar"] *')) {
      if (!el.children.length && /^dev( ·| \+|$)/.test(el.textContent?.trim() || '')) (el.closest('[class*="MuiChip"]') || el.parentElement || el).style.display = 'none';
    }
  });

// Leave test rows of the dev tenant out of an AG Grid list (rows whose text matches `pattern`, tested on the
// row's own text from its first cell). AG Grid places rows absolutely (translateY), so the rows below move up
// by the height of each dropped row; the footer count "Total (n)" and the footer sums (cells that share a
// col-id with a dropped row, numbers only) follow, so the list reads as the demo fixture would.
const dropGridRows = (page, pattern) =>
  page.evaluate((pattern) => {
    const re = new RegExp(pattern);
    const center = document.querySelector('main .ag-center-cols-container');
    if (!center) return 0;
    const dropped = [];
    for (const row of center.querySelectorAll('.ag-row')) {
      if (re.test(row.innerText.trim())) dropped.push(row);
    }
    if (!dropped.length) return 0;
    const droppedIdx = new Set(dropped.map((r) => r.getAttribute('row-index')));
    const height = parseFloat(dropped[0].style.height) || 38;
    // First number of a cell text: sign, value, thousands separator and the exact substring it came from.
    const num = (t) => {
      const m = /(-|−)?(\d{1,3}(?:[   ,]\d{3})+|\d+)/.exec(t || '');
      if (!m) return null;
      return { value: (m[1] ? -1 : 1) * Number(m[2].replace(/\D/g, '')), sep: (/\d([   ,])\d{3}/.exec(m[2]) || ['', ''])[1], match: m[0] };
    };
    const footer = document.querySelector('main .ag-floating-bottom');
    if (footer) {
      for (const cell of footer.querySelectorAll('[col-id]')) {
        const id = cell.getAttribute('col-id');
        const leaf = [...cell.querySelectorAll('*')].find((n) => !n.children.length && n.textContent.trim()) || cell;
        const text = leaf.textContent;
        const count = /^(\s*Total \()(\d+)(.*)$/.exec(text);
        if (count) { leaf.textContent = `${count[1]}${Number(count[2]) - dropped.length}${count[3]}`; continue; }
        const sum = num(text);
        if (!sum) continue;
        let minus = 0;
        for (const row of dropped) {
          const src = row.querySelector(`[col-id="${id}"]`);
          const v = src && num(src.textContent);
          if (v) minus += v.value;
        }
        if (!minus) continue;
        const next = sum.value - minus;
        const digits = String(Math.abs(next)).replace(/\B(?=(\d{3})+(?!\d))/g, sum.sep);
        leaf.textContent = text.replace(sum.match, `${next < 0 ? '−' : ''}${digits}`);
      }
    }
    for (const holder of document.querySelectorAll('main .ag-center-cols-container, main .ag-pinned-left-cols-container, main .ag-pinned-right-cols-container')) {
      for (const row of [...holder.querySelectorAll('.ag-row')]) {
        const idx = Number(row.getAttribute('row-index'));
        if (droppedIdx.has(row.getAttribute('row-index'))) { row.remove(); continue; }
        const above = [...droppedIdx].filter((d) => Number(d) < idx).length;
        const m = /translateY\(([\d.]+)px\)/.exec(row.style.transform || '');
        if (m && above) row.style.transform = `translateY(${Number(m[1]) - above * height}px)`;
        if (above) row.setAttribute('row-index', String(idx - above));
      }
    }
    // The "n results" counter above the list follows.
    const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      const m = /^(\s*)(\d+)( results?\s*)$/.exec(n.nodeValue);
      if (m) n.nodeValue = `${m[1]}${Number(m[2]) - dropped.length}${m[3]}`;
    }
    return dropped.length;
  }, pattern);

// Hide the controls of the given analytics dimensions (label + field), in report
// filters and in the Properties panel.
const hideControls = (page, labels) =>
  page.evaluate((labels) => {
    for (const el of document.querySelectorAll('label, p, span, div')) {
      if (el.children.length || !labels.includes(el.textContent?.replace('*', '').trim())) continue;
      let box = el;
      while (box.parentElement && !box.querySelector('.MuiFormControl-root, .MuiSelect-select')) box = box.parentElement;
      box.style.display = 'none';
    }
  }, labels);

// Open the item Properties side panel and leave out the fields of --hide
// (local test dimensions). The open state is kept in localStorage (this
// browser only), so it may already be open from an earlier shot.
const openProperties = async (page) => {
  const close = 'button[aria-label="Close properties"], button[aria-label="Fermer les propriétés"]';
  const open = 'button[aria-label="Open properties"], button[aria-label="Ouvrir les propriétés"]';
  await page.waitForSelector(`${close}, ${open}`, { timeout: 30000 });
  if (await page.$(open)) {
    await page.click(open);
    await sleep(800);
  }
  if (!HIDDEN_DIMENSIONS.length) return;
  // Each property is a label (.kanap-field-label, with a "*" when required) and
  // its field, side by side in one row: hide the row.
  // Dimension fields load after the others: wait until one of them is there.
  await page
    .waitForFunction(
      (labels) => [...document.querySelectorAll('aside .kanap-field-label')].some((el) => labels.includes(el.textContent?.replace('*', '').trim())),
      { timeout: 20000 },
      HIDDEN_DIMENSIONS,
    )
    .catch(() => {});
  await sleep(500);
  await page.evaluate((labels) => {
    for (const el of document.querySelectorAll('aside .kanap-field-label')) {
      if (labels.includes(el.textContent?.replace('*', '').trim())) el.parentElement.style.display = 'none';
    }
  }, HIDDEN_DIMENSIONS);
};

// Reports draw once their query answers: wait for a table row or a chart.
const waitForReport = (page) =>
  page
    .waitForFunction(() => document.querySelector('main table tbody tr, main .ag-row, main .ag-charts-wrapper canvas'), { timeout: 40000 })
    .catch(() => console.warn('report still empty'));

// Open a contract from the list by its name (contracts have no business reference, their address carries a UUID).
// Plaid feature page: ask Plaid a question in a fresh conversation, list of conversations folded,
// and wait for the answer to end. Each run writes a new conversation on the tenant.
// Scrolls the scrolling container that holds `text` so the text sits `top` px below its top edge (LinkedIn shots, 2026-10-27).
const scrollTextTo = async (page, text, top = 12) => {
  const r = await page.evaluate(({ text, top }) => {
    // Text nodes whose text starts with `text`, inside a scrolling container (the sticky header is skipped).
    const walker = document.createTreeWalker(document.querySelector('main') || document.body, NodeFilter.SHOW_TEXT);
    const found = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.nodeValue || '').trim().startsWith(text)) continue;
      let el = n.parentElement;
      while (el && el !== document.body && el.scrollHeight <= el.clientHeight + 2) el = el.parentElement;
      if (!el || el === document.body) continue;
      found.push({ t: n.parentElement, el });
    }
    if (!found.length) return 'not found';
    const { t, el } = found[0];
    const delta = t.getBoundingClientRect().top - el.getBoundingClientRect().top - top;
    el.scrollBy(0, delta);
    return `scrolled ${Math.round(delta)} in ${el.tagName}.${el.className}`;
  }, { text, top });
  console.log(`scrollTextTo(${text}): ${r}`);
};

const askPlaid = async (page, question, done) => {
  await page.waitForSelector('textarea', { timeout: 30000 });
  const toggle = await page.$('main button:has(svg[data-testid="MenuIcon"])');
  if (toggle && (await page.evaluate(() => /New conversation/.test(document.querySelector('main')?.innerText || '')))) {
    await toggle.click();
    await sleep(600);
  }
  await page.type('textarea', question);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('button[aria-label="Stop generating"]'), { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('button[aria-label="Stop generating"]'), { timeout: 240000 });
  if (done) await page.waitForFunction(done, { timeout: 60000 }).catch(() => console.warn('expected answer not seen'));
  await sleep(1500);
  // Bring the question to the top of the conversation, the answer below it.
  await page.evaluate(() => {
    const you = [...document.querySelectorAll('main *')].filter((n) => !n.children.length && n.textContent?.trim() === 'You').pop();
    you?.scrollIntoView({ block: 'start' });
  });
  await sleep(600);
};

// Article "moving off Excel" (2026-12-06): Kad imports a French home-made application inventory
// (scripts/fixtures/inventaire-applicatif.xlsx). The preview is left pending (nothing approved): reject the card afterwards.
// --reopen opens the conversation again instead of asking (nothing written).
const INVENTORY_IMPORT_TITLE = 'Import these applications.';
const openInventoryImport = async (page) => {
  const title = INVENTORY_IMPORT_TITLE;
  if (has('reopen')) {
    await page.waitForSelector('textarea', { timeout: 30000 });
    await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 15000 }, title);
    const [conversation] = await page.$$(`xpath/.//*[normalize-space(text())="${title}"]`);
    await conversation.click();
    await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => b.innerText.trim() === 'Approve'), { timeout: 30000 });
    const toggle = await page.$('main button:has(svg[data-testid="MenuIcon"])');
    if (toggle && (await page.evaluate(() => /New conversation/.test(document.querySelector('main')?.innerText || '')))) {
      await toggle.click();
      await sleep(600);
    }
  } else {
    await page.waitForFunction(() => document.querySelector('main textarea') || /I agree/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
    const [consent] = await page.$$('xpath/.//main//label[contains(., "I agree")]//input[@type="checkbox"]');
    if (consent) await consent.click();
    await page.waitForSelector('textarea', { timeout: 30000 });
    const input = await page.$('input[type="file"]');
    await input.uploadFile(resolve('scripts/fixtures/inventaire-applicatif.xlsx'));
    await page.waitForFunction(() => /inventaire-applicatif/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 });
    const t0 = Date.now();
    await askPlaid(page, title, () => /Approve/i.test(document.querySelector('main')?.innerText || ''));
    console.log(`Kad answered in ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  await sleep(1500);
  await hideDevBadge(page);
};

// Kad feature page, read-only variant: open a conversation that already exists on the tenant (found by its
// title in the conversation search; --conversation N picks the Nth one of the list, 0 = the most recent) instead
// of asking again, so nothing is written. Same final view as askPlaid: list folded, the question at the top.
const openConversation = async (page, title, done) => {
  await page.waitForSelector('textarea', { timeout: 30000 });
  const search = await page.waitForSelector('input[placeholder*="Search conversations"]', { timeout: 20000 });
  const prefix = title.slice(0, 40);
  await search.type(prefix, { delay: 15 });
  await sleep(2500);
  const hits = await page.$$(`xpath/.//*[starts-with(normalize-space(text()), "${prefix}")]`);
  if (!hits.length) throw new Error(`no existing conversation "${prefix}": ask again with askPlaid`);
  await hits[Math.min(Number(flag('conversation', 0)), hits.length - 1)].click();
  await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('You'), { timeout: 30000 });
  if (done) await page.waitForFunction(done, { timeout: 60000 }).catch(() => console.warn('expected answer not seen'));
  await sleep(2000);
  const toggle = await page.$('main button:has(svg[data-testid="MenuIcon"])');
  if (toggle && (await page.evaluate(() => /New conversation/.test(document.querySelector('main')?.innerText || '')))) {
    await toggle.click();
    await sleep(600);
  }
  await page.evaluate(() => {
    const you = [...document.querySelectorAll('main *')].filter((n) => !n.children.length && n.textContent?.trim() === 'You')[0];
    you?.scrollIntoView({ block: 'start' });
  });
  await sleep(800);
};

const openContract = async (page, name) => {
  await page.waitForFunction((n) => document.querySelector('main')?.innerText.includes(n), { timeout: 30000 }, name);
  const [cell] = await page.$$(`xpath/.//main//*[normalize-space(text())="${name}"]`);
  await cell.click();
  await page.waitForFunction(() => location.pathname.includes('/overview'), { timeout: 20000 });
  await page.waitForFunction(() => /Without a decision|Deadlines/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => {});
  await sleep(1000);
};

// Agents page (plan §8): the Fromage & Co fixture agent and its demo run. Opens its workspace on one tab
// (monitor, approvals, performance, settings); the key in the address comes from the tenant.
const AGENT_NAME = 'Fromage Service Desk Agent';
const openAgent = async (page, tab) => {
  await page.waitForFunction((n) => document.querySelector('main')?.innerText.includes(n), { timeout: 30000 }, AGENT_NAME);
  const [link] = await page.$$(`xpath/.//main//*[normalize-space(text())="${AGENT_NAME}"]`);
  await link.click();
  await page.waitForFunction(() => /^\/agents\/(?!approvals$|activity$|shared-context$)[^/]+$/.test(location.pathname), { timeout: 20000 });
  const url = new URL(page.url());
  url.searchParams.set('tab', tab);
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 30000 });
  // A full navigation: hide the devtools button again, as the main loop does after its own.
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '.tsqd-open-btn-container{display:none!important}';
    document.head.appendChild(style);
  });
  await page.waitForFunction((n) => document.querySelector('main')?.innerText.includes(n), { timeout: 30000 }, AGENT_NAME);
  await sleep(2000);
};

const PAGES = {
  dashboard: { path: '/', waitFor: 'main', prepare: waitForWidgets },
  // Incidents feature page (October 2026), fromage fixture on the local dev tenant (INC-20 to INC-29): INC-23 carries a filled review,
  // INC-24 the personal data and authority notification, INC-22 the most links.
  'feature-incidents-register': {
    frame: 1920,
    // Category filter: leaves out test incidents filed under "Other" on the shared dev tenant.
    path: `/it/incidents?filters=${encodeURIComponent(JSON.stringify({ category: { filterType: 'set', values: ['infrastructure', 'application', 'data', 'supplier', 'security'] } }))}`,
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => document.querySelectorAll('main .ag-row, main table tbody tr').length > 3, { timeout: 30000 }).catch(() => {});
      await sleep(1500);
      // Test incidents of the shared dev tenant (INC-44, INC-52, filed under Infrastructure): not part of the Fromage fixture (INC-20 to INC-29).
      await dropGridRows(page, '^INC-(44|52)\\n');
    },
  },
  'feature-incidents-review': {
    frame: 1920,
    path: '/it/incidents/INC-23/overview',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Root cause'), { timeout: 30000 }).catch(() => {});
    },
  },
  'feature-incidents-compliance': {
    frame: 1280,
    path: '/it/incidents/INC-24/relations',
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await sleep(1000);
      // Scroll the Properties panel down to its compliance fields.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('aside, aside *')) {
          if (el.scrollHeight > el.clientHeight + 20 && getComputedStyle(el).overflowY !== 'visible') el.scrollTop = el.scrollHeight;
        }
      });
    },
  },
  'feature-incidents-relations': {
    frame: 1440, path: '/it/incidents/INC-22/relations', waitFor: 'main' },
  // Plaid feature page (2026-10-26): a question across contracts and applications, answered from live data.
  'feature-plaid-query': {
    frame: 1920,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      const question = 'Which contracts must be decided in the next 90 days, and which applications do they cover? Answer in one message, with a table.';
      const done = () => /SAP Maintenance/.test(document.querySelector('main')?.innerText || '');
      // Default: open an existing conversation (read-only). --ask-again writes a new one, as askPlaid always did.
      if (has('ask-again')) await askPlaid(page, question, done);
      else await openConversation(page, question, done);
    },
  },
  // Plaid feature page: a write prepared as a preview (nothing approved).
  'feature-plaid-preview': {
    frame: 1440,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      // T-15 SAP maintenance renewal negotiation, open, on a tenant loaded from scratch (fromage-co, 2026-11-09); was T-30 on fromage.
      await askPlaid(page, 'Move task T-15 to in progress and add the comment: Call with SAP on 18 November to discuss the 2027 price. Show me the preview first.', () => /pending/i.test(document.querySelector('main')?.innerText || ''));
// The preview stays open in the side panel, with its fields and its pending state.
      await sleep(800);
    },
  },
  // Plaid feature page: the Claude section uses a screenshot of Claude itself (claude.ai, taken by the maintainer).
  // Plaid feature page: Admin > Plaid, provider status, included model and its processing location, monthly usage, feature switches.
  'feature-plaid-admin': { frame: 1440, path: '/admin/ai', waitFor: 'main' },
  // LinkedIn opening post (2026-10-27, retaken 2026-11-09 for Kadratis): budget, contract, applications, vulnerabilities and
  // portfolio, in the post's order; the sixth image is the feature-plaid-query shot. Frames as chosen on 2026-10-27.
  'linkedin-budget-top-opex': {
    frame: 1920,
    path: '/ops/reports/top-opex?scope=opex',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Largest OPEX lines'), { timeout: 30000 }).catch(() => console.warn('OPEX tab not applied'));
      await pickSelect(page, 'Chart type', 'Horizontal bar chart');
      await hideControls(page, HIDDEN_DIMENSIONS);
      await sleep(1500);
    },
  },
  'linkedin-contract': {
    frame: 1600,
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await openContract(page, 'SAP Maintenance & Support');
    },
  },
  'linkedin-compliance': {
    frame: 1600,
    path: '/it/applications/APP-8/compliance',
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('planned in V'), { timeout: 30000 }).catch(() => console.warn('recovery wave not seen'));
      await sleep(1000);
      await scrollTextTo(page, 'Business criticality', 4);
      await sleep(700);
    },
  },
  'linkedin-vulnerabilities': {
    frame: 1920,
    path: '/it/vulnerabilities?exploited=1',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.waitForFunction(() => /Total: [\d,]+ rows/.test(document.querySelector('.ag-floating-bottom')?.textContent || ''), { timeout: 30000 }).catch(() => {});
      await sleep(1000);
    },
  },
  'linkedin-request-scoring': {
    frame: 1440,
    path: '/portfolio/requests/REQ-3/scoring',
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => /Evaluation criteria/.test(document.querySelector('main')?.innerText || '') && /Cave Climate Digital Twin/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
      await scrollTextTo(page, 'Business value', 0);
      await sleep(700);
    },
  },
  // Agents page, in section order: autonomy ladder (Performance tab), a proposal awaiting approval,
  // the agent settings, the activity record, the agent's own approval queue.
  'agent-autonomy': {
    frame: 1280, // the section is the end of the page: at 1440 the page stops scrolling with a chart above it
    path: '/agents',
    waitFor: 'main',
    async prepare(page) {
      await openAgent(page, 'performance');
      const [title] = await page.$$('xpath/.//main//*[normalize-space(text())="Autonomy"]');
      if (title) await title.evaluate((n) => n.scrollIntoView({ block: 'start' })); else console.warn('Autonomy section not found');
      await sleep(1000);
    },
  },
  'agent-proposal': {
    frame: 1440,
    path: '/agents/approvals',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Waiting for approval/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => console.warn('no proposal waiting'));
      await sleep(1500);
      // The section speaks of the sources the agent used: bring the first drafted reply, which ends with them, to the top.
      await scrollTextTo(page, 'Requester reply', 16);
      await sleep(800);
      // The reply sits in its own scrolling box: scroll that box to its end, where the reply lists its sources.
      await page.evaluate(() => {
        const reply = [...document.querySelectorAll('main pre')].find((n) => /\nSources:\n/.test(n.textContent || ''));
        let box = reply?.parentElement;
        while (box && box.scrollHeight <= box.clientHeight + 2) box = box.parentElement;
        if (box && box !== document.querySelector('main') && !box.contains(document.querySelector('main'))) box.scrollTop = box.scrollHeight;
        else console.warn('reply box not found');
      });
      await sleep(800);
    },
  },
  'agent-settings': {
    frame: 1440, path: '/agents', waitFor: 'main', prepare: (page) => openAgent(page, 'settings') },
  'agent-activity': {
    frame: 1440,
    path: '/agents/activity',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Drafted a proposal|Proposal created|Action executed/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => console.warn('no activity'));
      await sleep(1500);
      // Kad's own write previews (the feature-plaid-preview shots) land in this timeline under a raw action key, and the
      // fixture's sample triage leaves a "[… triage]" entry: neither is the agent's own run. Drops each such row
      // (the timeline entry that holds the marker and a Trace link).
      await page.evaluate(() => {
        const leaves = [...document.querySelectorAll('main *')].filter((n) => !n.children.length && /kanap\.mutation|mutation preview|\[[^\]]*triage\]/.test(n.textContent || ''));
        for (const leaf of leaves) {
          let row = leaf;
          while (row.parentElement && !(row.parentElement.children.length > 3 && /Trace/.test(row.innerText))) row = row.parentElement;
          if (row.parentElement) row.remove();
        }
      });
      await sleep(500);
    },
  },
  'agent-queue': {
    frame: 1440, path: '/agents', waitFor: 'main', prepare: (page) => openAgent(page, 'approvals') },
  // Contracts feature page: list with the 2026 commitment, budget and gap. Read-only.
  'feature-contracts-list': {
    frame: 1920,
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1000);
      await (await page.$('.MuiSelect-select')).click();
      await page.waitForSelector('li[role="option"]', { timeout: 10000 });
      await sleep(400);
      await clickText(page, 'li[role="option"]', String(new Date().getFullYear()));
      await page.waitForFunction(() => /Committed \d{4}/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 }).catch(() => {});
      await sleep(1500);
      // Test contract of the shared dev tenant ("KANAP", supplier KANAP): not part of the Fromage fixture.
      await dropGridRows(page, '^KANAP\\n');
      // The test contract has no budget line: it is counted by the "No budget line (n)" shortcut.
      await page.evaluate(() => {
        const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
        for (let n; (n = walker.nextNode());) {
          const m = /^(No budget line \()(\d+)(\))$/.exec(n.nodeValue.trim());
          if (m) n.nodeValue = `${m[1]}${Number(m[2]) - 1}${m[3]}`;
        }
      });
    },
  },
  // Contracts feature page: SAP Maintenance & Support, deadlines and the renewal decision. Read-only.
  'feature-contracts-overview': {
    frame: 1440,
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await openContract(page, 'SAP Maintenance & Support');
    },
  },
  // Contracts feature page: the same contract after "Terminate" (nothing confirmed: the panel is left open as is).
  'feature-contracts-cancel': {
    frame: 1920,
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await openContract(page, 'SAP Maintenance & Support');
      await clickText(page, 'button', 'Terminate');
      await page.waitForFunction(() => /lose this contract|will not renew/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 }).catch(() => {});
      await sleep(1000);
    },
  },
  // Contracts feature page: Budget tab of SAP Maintenance & Support (contracts have no business reference).
  'feature-contracts-budget': {
    frame: 1920,
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('SAP Maintenance & Support'), { timeout: 30000 });
      const [cell] = await page.$$('xpath/.//main//*[normalize-space(text())="SAP Maintenance & Support"]');
      await cell.click();
      await page.waitForFunction(() => location.pathname.includes('/overview'), { timeout: 20000 });
      await page.goto(page.url().replace(/\/overview.*$/, '/budget'), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Commitment and coverage'), { timeout: 30000 }).catch(() => {});
      // The current year: its linked lines carry amounts.
      await clickText(page, 'main button, main [role="tab"]', String(new Date().getFullYear()));
      await sleep(1500);
      // Leave out floating development widgets in the bottom right corner.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (cs.position === 'fixed' && r.width > 0 && r.width < 120 && r.bottom > innerHeight - 120 && r.right > innerWidth - 120) el.style.display = 'none';
        }
      });
    },
  },
  // Same dashboard, after opening a few records: "Recently viewed" is kept in
  // localStorage by each workspace page, so it is only filled within this browser
  // session. Refs (PRJ-6, T-2...) resolve in the URL; last visited shows first.
  'dashboard-rich': {
    path: '/',
    waitFor: 'main',
    visit: [
      '/it/applications/APP-8', // SAP S/4HANA
      '/portfolio/projects/PRJ-12', // Customer 360 Data Contracts
      '/portfolio/requests/REQ-3', // Cave Climate Digital Twin
      '/portfolio/tasks/T-2', // SAP Cheddar vendor selection
      '/portfolio/projects/PRJ-3', // Fromage-as-a-Service
      '/portfolio/projects/PRJ-6', // SAP Cheddar Migration
    ],
    prepare: waitForWidgets,
  },
  plaid: { path: '/ai', waitFor: 'main' },
  'chargeback-global': {
    path: '/ops/reports/chargeback/global',
    waitFor: 'main',
    prepare: (page) => page.waitForFunction(() => /Overall total\s+[\d,  ]{3,}/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }),
  },
  'chargeback-company': {
    path: '/ops/reports/chargeback/company',
    waitFor: 'main',
    async prepare(page) {
      // The autocomplete is disabled until the company lookup resolves.
      await page.waitForFunction(
        () => {
          const el = document.querySelector('.MuiAutocomplete-root input');
          return el && !el.disabled;
        },
        { timeout: 20000 },
      );
      const input = await page.$('.MuiAutocomplete-root input');
      await input.click();
      await sleep(200);
      await page.keyboard.type(COMPANY_NAME, { delay: 20 });
      await page.waitForSelector('li[role="option"]', { timeout: 15000 });
      const options = await page.$$('li[role="option"]');
      for (const option of options) {
        const text = await option.evaluate((el) => el.textContent?.trim() || '');
        if (text.startsWith(COMPANY_NAME)) {
          await option.click();
          break;
        }
      }
      await page.waitForFunction(
        () => !document.body.innerText.includes('Select a company to explore'),
        { timeout: 20000 },
      );
    },
  },
  'allocation-default': { path: '/ops/operations/allocation-default', waitFor: 'main' },
  'budget-operations': { path: '/ops/operations', waitFor: 'main' },
  'reports-landing': { path: '/ops/reports', waitFor: 'main' },
  // Budget presentation set: one item across years and columns, costed lines, organisation, settings, reports.
  'budget-cost-centers': { path: '/master-data/cost-centers', waitFor: 'main' },
  'budget-calendars': { path: '/master-data/working-day-calendars', waitFor: 'main' },
  'budget-columns': { path: '/ops/operations/columns', waitFor: 'main' },
  'budget-freeze': { path: '/ops/operations/freeze', waitFor: 'main' },
  'budget-rows': { path: '/ops/operations/budget-rows', waitFor: 'main' },
  'budget-compare': {
    path: '/ops/reports/budget-columns-compare',
    waitFor: 'main',
    prepare: async (page) => {
      // Second selection: 2027 A0 → 2026 A3, so the chart compares budget and landing of the same year.
      await page.waitForSelector('.MuiSelect-select', { timeout: 20000 });
      await sleep(1500);
      // Select by current text: the last select showing `from` becomes `to`.
      const choose = async (from, to) => {
        const selects = await page.$$('.MuiSelect-select');
        let target = null;
        for (const el of selects) {
          const label = await el.evaluate((n) => n.textContent?.trim() || '');
          if (label === from) target = el;
        }
        if (!target) { console.warn(`select '${from}' not found`); return; }
        await target.click();
        await page.waitForSelector('li[role="option"]', { timeout: 10000 });
        for (const option of await page.$$('li[role="option"]')) {
          const label = await option.evaluate((el) => el.textContent?.trim() || '');
          if (label === to) { await option.click(); break; }
        }
        await sleep(800);
      };
      await choose('2027', '2026');
      await choose('A0 Budget', 'A3 Atterrissage');
      await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length > 1, { timeout: 30000 }).catch(() => {});
      await sleep(1500);
    },
  },
  // Compliance article (October 2026): application classification, fromage fixture (#487).
  'compliance-tab': {
    path: '/it/applications/APP-8/compliance', // SAP S/4HANA: V1, interface to a V2 application
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('planned in V'), { timeout: 30000 });
      await sleep(1000);
    },
  },
  'compliance-catalog': {
    path: '/it/settings',
    waitFor: 'main',
    async prepare(page) {
      // Opens the editor only; nothing is saved.
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Edit catalog'), { timeout: 20000 });
      await clickText(page, 'button', 'Edit catalog');
      await page.waitForSelector('.MuiDialog-paper', { timeout: 15000 });
      await sleep(1500);
    },
  },
  'compliance-tile': { path: '/', waitFor: 'main', prepare: waitForWidgets },
  'compliance-applications': {
    path: '/it/applications',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      // Classification columns in, unrelated ones out (column choice is kept in localStorage only).
      await clickText(page, 'button', 'Choose columns');
      await page.waitForSelector('.MuiPopover-paper', { timeout: 10000 });
      for (const label of ['Environments', 'Publisher', 'Derived users (Y)', 'Created', 'Cyber criticality', 'Recovery wave', 'RTO', 'RPO', 'Data class', 'Classification review']) {
        await clickText(page, '.MuiPopover-paper label', label);
      }
      await page.keyboard.press('Escape');
      await sleep(800);
      // Two clicks: most critical first.
      for (let i = 0; i < 2; i++) {
        await page.click('.ag-header-cell[col-id="criticality"] .ag-header-cell-label').catch(() => console.warn('criticality header not found'));
        await sleep(1200);
      }
    },
  },
  // Budget feature page and budget articles, version 26.10.1 (2026-10-13): --out public/screenshots.
  // Read-only: nothing is saved, the copy runs a preview only.
  'budget-lines-grid-2026-10-13': {
    path: '/ops/budget',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.waitForFunction(() => /Total \(\d+ lines\)/.test(document.querySelector('.ag-floating-bottom')?.textContent || ''), { timeout: 30000 });
      await sleep(1000);
    },
  },
  'budget-allocations-2026-10-13': {
    path: `/ops/budget/${ALLOC_ITEM_ID}/allocations?year=2026`,
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => /100(\.00)?%/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
    },
  },
  'budget-top-lines-2026-10-13': {
    path: '/ops/reports/top-opex?scope=opex',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Largest OPEX lines'), { timeout: 30000 }).catch(() => console.warn('OPEX tab not applied'));
      await pickSelect(page, 'Chart type', 'Pie chart');
      await hideControls(page, HIDDEN_DIMENSIONS);
      await sleep(1500);
    },
  },
  'budget-lines-filters-2026-12-06': {
    path: '/ops/budget',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      // Hide Paying company so the 2026 amounts fit next to the Account column (column choice is kept in localStorage only).
      await setColumns(page, { off: ['Paying company', 'Contract', 'Allocation'] });
      // Account set filter: clear, then tick the two software accounts.
      const col = await page.$eval('.ag-header-cell[col-id="account_display"]', (h) => h.getAttribute('aria-colindex'));
      await page.click(`.ag-floating-filter[aria-colindex="${col}"] button`);
      await page.waitForFunction(
        () => [...document.querySelectorAll('.ag-popup button')].some((b) => b.textContent?.trim() === 'None')
          && document.querySelectorAll('.ag-popup label').length > 2,
        { timeout: 20000 },
      );
      await clickText(page, '.ag-popup button', 'None');
      await sleep(500);
      for (const account of SOFTWARE_ACCOUNTS) await clickText(page, '.ag-popup label', account);
      await page.waitForFunction(
        () => document.querySelector('.ag-floating-filter')?.closest('.ag-header')?.textContent?.includes('2 selected'),
        { timeout: 30000 },
      ).catch(() => console.warn('account filter not applied'));
      await sleep(1500);
    },
  },
  // Budget tab opened with the list filter in the URL: the "n of N" pill counts the filtered lines.
  'budget-tab-2026-12-06': {
    path: `/ops/budget/${SAAS_ITEM_ID}/budget?year=2026&filters=${encodeURIComponent(
      JSON.stringify({ account_display: { filterType: 'set', values: SOFTWARE_ACCOUNTS } }),
    )}`,
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => / of \d+/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 });
      await sleep(1000);
    },
  },
  'budget-quantity-price-2026-12-06': {
    path: `/ops/budget/${STAFFING_ITEM_ID}/budget?year=2026`,
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('FTE over the period'), { timeout: 30000 });
      await sleep(1000);
    },
  },
  // Preview only (never "Copy"): all lines, 2026 Expected landing -> 2027 Budget, +3 %.
  'copy-budget-columns-2026-12-06': {
    path: '/ops/operations/copy-budget',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1000);
      await pickSelect(page, 'Source year', '2026');
      await pickSelect(page, 'Source column', 'Expected landing');
      await pickSelect(page, 'Destination year', '2027');
      await pickSelect(page, 'Destination column', 'Budget');
      const [pct] = await page.$$('xpath/.//*[normalize-space(text())="Percentage increase"]/following::input[1]');
      await pct.click({ clickCount: 3 });
      await page.keyboard.type('3');
      // Since the 26.12 copy page the preview runs by itself once the options are complete (no Preview button).
      await page.waitForFunction(() => /To copy/.test(document.querySelector('main')?.innerText || '') && !/Calculating/i.test(document.querySelector('main')?.innerText || ''), { timeout: 60000 });
      await sleep(1500);
      // The percentage field keeps its focus and its help tooltip: leave both.
      await page.evaluate(() => document.activeElement?.blur());
      await page.mouse.move(1500, 20);
      await sleep(1000);
    },
  },
  'reporting-landing-2026-12-06': {
    path: '/ops/reports',
    waitFor: 'main',
    prepare: (page) => page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Cost per FTE'), { timeout: 20000 }),
  },
  // Last year's landing against this year's budget (2027 is empty on the demo tenant).
  'top-increase-2026-12-06': {
    path: '/ops/reports/opex-delta?scope=opex',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await pickSelect(page, 'Source year', '2025');
      await pickSelect(page, 'Source metric', 'Expected landing');
      await pickSelect(page, 'Destination year', '2026');
      await pickSelect(page, 'Destination metric', 'Budget');
      await hideControls(page, HIDDEN_DIMENSIONS);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Expected landing (2025)'), { timeout: 30000 });
      await sleep(1500);
    },
  },
  'cost-per-fte-2026-12-06': {
    path: '/ops/reports/cost-per-fte?scope=opex',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await pickSelect(page, 'Group by', 'Supplier');
      // 2026 Budget against 2026 Expected landing: 2025 and 2027 carry no FTE on the demo tenant.
      await pickSelect(page, 'Columns', '2026', 1);
      await pickSelect(page, 'Columns', 'Expected landing', 4);
      await hideControls(page, HIDDEN_DIMENSIONS);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Expected landing 2026'), { timeout: 30000 });
      await sleep(1500);
    },
  },
  'chargeback-default-method-2026-10-13': {
    path: '/ops/operations/allocation-default',
    waitFor: 'main',
    prepare: (page) => page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Headcount'), { timeout: 20000 }),
  },
  'chargeback-global-2026-10-13': {
    path: '/ops/reports/chargeback/global',
    waitFor: 'main',
    prepare: (page) => page.waitForFunction(() => /Overall total\s+[\d,  ]{3,}/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }),
  },
  'analytics-dimensions-2026-10-13': {
    path: '/master-data/analytics',
    waitFor: 'main',
    prepare: (page) => page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 30000 }),
  },
  'analytics-line-properties-2026-10-13': {
    path: `/ops/budget/${ANALYTICS_ITEM_ID}`,
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => document.querySelector('aside')?.innerText.includes('Cost pool'), { timeout: 30000 });
      await sleep(1000);
    },
  },
  'analytics-report-2026-10-13': {
    path: '/ops/reports/analytics?scope=opex',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Group OPEX totals by Cost pool'), { timeout: 30000 }).catch(() => console.warn('OPEX tab not applied'));
      await sleep(1500);
    },
  },
  // Range report: 2025 to 2026 (2027 is empty on the demo tenant), drawn as lines.
  'analytics-report-range-2026-10-13': {
    path: '/ops/reports/analytics?scope=opex',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await pickSelect(page, 'Start year', '2025');
      await pickSelect(page, 'End year', '2026');
      await sleep(1500);
    },
  },
  // OPEX/CAPEX article (2026-10-17, retaken 2026-12-06): the budget lines, OPEX and CAPEX together, Type and Budget reference columns.
  // Quick filter and column choice stay in this browser only; nothing is saved server side.
  'opex-capex-list-2026-12-06': {
    path: '/ops/budget',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      // "Program" is called "Budget reference" since 26.12.
      await setColumns(page, { on: ['Budget reference'], off: ['Paying company', 'Contract', 'Allocation', 'Expected landing Y (2026)', 'Task'] });
      // Whole list, OPEX and CAPEX together, no quick filter: the Type column carries the point.
      await page.waitForFunction(() => /Total \(\d+ lines\)/.test(document.querySelector('.ag-floating-bottom')?.textContent || ''), { timeout: 30000 });
      await sleep(1500);
    },
  },
  // OPEX/CAPEX article (2026-10-17): CAPEX line of the S/4HANA program, Properties panel open.
  'opex-capex-line-properties-2026-12-06': {
    path: '/ops/budget/BL-119',
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => /Program|Budget reference/.test(document.querySelector('aside')?.innerText || ''), { timeout: 30000 });
      await sleep(1500);
      await hideControls(page, HIDDEN_DIMENSIONS);
      await sleep(1000);
    },
  },
  // OPEX/CAPEX article (2026-10-17): Analytics dimensions report, CAPEX tab, Purpose, 2026.
  'opex-capex-report-purpose-2026-12-06': {
    path: '/ops/reports/analytics?scope=capex',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('CAPEX by Cost pool'), { timeout: 30000 }).catch(() => console.warn('CAPEX tab not applied'));
      await pickSelect(page, 'Dimension', 'Purpose');
      await hideControls(page, HIDDEN_DIMENSIONS);
      await page.waitForFunction(() => /Total Budget/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1500);
    },
  },
  // OPEX/CAPEX article (2026-10-17): "Change type..." window open on a CAPEX line; shot taken before Cancel, nothing is saved.
  'opex-capex-change-type-2026-12-06': {
    path: '/ops/budget/BL-119',
    waitFor: 'main',
    async prepare(page) {
      await openProperties(page);
      await page.waitForFunction(() => [...document.querySelectorAll('aside button, aside a, aside [role="button"]')].some((b) => /^Change type/.test(b.textContent?.trim())), { timeout: 30000 });
      await hideControls(page, HIDDEN_DIMENSIONS);
      await (await page.$$('xpath/.//aside//*[(self::button or self::a or @role="button") and starts-with(normalize-space(.), "Change type")]'))[0].click();
      await page.waitForSelector('.MuiDialog-paper', { timeout: 15000 });
      await hideControls(page, HIDDEN_DIMENSIONS);
      await sleep(1500);
    },
  },
  // FTE article (2026-10-18): Revision 2026 of BL-83 built from three lines (local demo data), Properties closed.
  'fte-quantity-price-2026-12-06': {
    path: '/ops/budget/BL-83/budget?year=2026',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('button[aria-pressed]', { timeout: 30000 });
      const close = 'button[aria-label="Close properties"]';
      if (await page.$(close)) { await page.click(close); await sleep(800); }
      await (await page.$$('xpath/.//button[@aria-pressed and starts-with(normalize-space(.), "Revision")]'))[0].click();
      await sleep(800);
      await clickText(page, '[role="tab"]', 'Quantity and price');
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('FTE over the period'), { timeout: 30000 });
      await sleep(1000);
    },
  },
  // FTE article (2026-10-18): working-day calendars list (standards, "218 working days", "No leave").
  'fte-calendars-2026-12-06': {
    path: '/master-data/working-day-calendars',
    waitFor: 'main',
    prepare: (page) => page.waitForFunction(() => /218 working days/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }),
  },
  // FTE article (2026-10-18): Staffing by month report, Budget 2026, grouped by supplier.
  'fte-staffing-by-month-2026-12-06': {
    path: '/ops/reports/staffing?scope=all',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await pickSelect(page, 'Group by', 'Supplier');
      await hideControls(page, HIDDEN_DIMENSIONS);
      await sleep(1500);
    },
  },
  // FTE article (2026-10-18): Cost per FTE report, all lines, grouped by supplier, 2026 Budget and Expected landing.
  'fte-cost-per-fte-2026-12-06': {
    path: '/ops/reports/cost-per-fte?scope=all',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await pickSelect(page, 'Group by', 'Supplier');
      await pickSelect(page, 'Columns', '2026', 1);
      await pickSelect(page, 'Columns', 'Expected landing', 4);
      await hideControls(page, HIDDEN_DIMENSIONS);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Expected landing 2026'), { timeout: 30000 });
      await sleep(1500);
    },
  },
  // FTE article (2026-10-18): budget lines with FTE declared, Budget and Expected landing 2026 amounts and FTE side by side.
  // Quick column choice and filter stay in this browser only; nothing is saved server side.
  'fte-budget-lines-2026-12-06': {
    path: '/ops/budget',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await setColumns(page, { on: ['Budget FTE (2026)', 'Expected landing FTE (2026)', 'FTE declared', 'Expected landing Y (2026)'], off: ['Paying company', 'Contract', 'Allocation', 'Account', 'Task'] });
      // FTE declared set filter: Yes only.
      const col = await page.$eval('.ag-header-cell[col-id="has_fte"]', (h) => h.getAttribute('aria-colindex'));
      await page.click(`.ag-floating-filter[aria-colindex="${col}"] button`);
      await page.waitForFunction(() => document.querySelectorAll('.ag-popup label').length > 1, { timeout: 20000 });
      await clickText(page, '.ag-popup button', 'None');
      await sleep(500);
      await clickText(page, '.ag-popup label', 'Yes');
      await page.waitForFunction(
        () => document.querySelector('.ag-floating-filter')?.closest('.ag-header')?.textContent?.includes('selected'),
        { timeout: 30000 },
      ).catch(() => console.warn('FTE declared filter not applied'));
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => /Total \(\d+ lines\)/.test(document.querySelector('.ag-floating-bottom')?.textContent || ''), { timeout: 30000 });
      await sleep(1500);
    },
  },
  // Currencies article (2026-10-20): currency settings page, settings form and exchange rate table. Read-only.
  'currency-settings-2026-12-06': {
    path: '/ops/operations/currency',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /\d\.\d{6}/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1500);
    },
  },
  // Currencies article (2026-10-20): lines of the two subsidiaries (EUR and USD) side by side, totals in the reporting currency.
  // Paying company = both companies, quick filter --q (default "telecom"). Column choice and filters stay in this browser only;
  // run it apart from the other list shots.
  'currency-us-lines-2026-12-06': {
    path: '/ops/budget',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await setColumns(page, { on: ['Currency', 'Expected landing Y (2026)'], off: ['Contract', 'Allocation', 'Task'] });
      const col = await page.$eval('.ag-header-cell[col-id="paying_company_name"]', (h) => h.getAttribute('aria-colindex'));
      await page.click(`.ag-floating-filter[aria-colindex="${col}"] button`);
      await page.waitForFunction(
        () => [...document.querySelectorAll('.ag-popup button')].some((b) => b.textContent?.trim() === 'None')
          && document.querySelectorAll('.ag-popup label').length > 1,
        { timeout: 20000 },
      );
      await clickText(page, '.ag-popup button', 'None');
      await sleep(500);
      for (const company of ['Fromage & Co SA', 'Fromage & Co Inc.']) await clickText(page, '.ag-popup label', company);
      await sleep(1500);
      await page.keyboard.press('Escape');
      await page.type('input[placeholder="Quick filter"]', flag('q', 'telecom'), { delay: 20 });
      await page.waitForFunction(() => /Total \(\d+ lines\)/.test(document.querySelector('.ag-floating-bottom')?.textContent || ''), { timeout: 30000 });
      await sleep(1500);
      await page.mouse.click(1000, 140);
      await sleep(1000);
    },
  },
  // Currencies article (2026-10-20): "Manual exchange rate" dialog opened on the USD cell of 2027, 0.89 typed, never saved.
  'currency-manual-rate-2026-12-06': {
    path: '/ops/operations/currency',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /\d\.\d{6}/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
      // Years are the column headers; USD is a row: click the cell where they cross.
      const handle = await page.evaluateHandle(() => {
        const table = [...document.querySelectorAll('main table')].find((t) => /Latest FX rate/.test(t.closest('div')?.parentElement?.innerText || '') || t.innerText.includes('USD'));
        const ths = [...table.querySelectorAll('thead th')];
        const idx = ths.findIndex((th) => th.textContent.trim().startsWith('2027'));
        const row = [...table.querySelectorAll('tbody tr')].find((tr) => tr.children[0]?.textContent.trim() === 'USD');
        return row?.children[idx] || null;
      });
      const cell = handle.asElement();
      if (!cell) throw new Error('2027 USD cell not found');
      await cell.click();
      await page.waitForSelector('.MuiDialog-paper', { timeout: 15000 });
      await sleep(800);
      // Typed over the prefill; never saved (the shot ends with the dialog open, the browser closes after).
      const input = await page.$('.MuiDialog-paper input');
      await input.click();
      await page.keyboard.down('Control');
      await page.keyboard.press('KeyA');
      await page.keyboard.up('Control');
      await page.keyboard.type('0.89');
      await sleep(1000);
    },
  },
  // IT contracts article (2026-10-17): SAP Maintenance & Support, Overview tab (deadline sentence, terms timeline, decision panel).
  'contracts-sap-overview-2026-12-06': {
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await openSapContract(page);
      await sleep(1000);
    },
  },
  // IT contracts article (2026-10-17): contracts list, quick filter "To decide within 90 days".
  'contracts-to-decide-2026-12-06': {
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1000);
      // Year select first (2026 carries the budget on the demo tenant), then the quick filter.
      await (await page.$('.MuiSelect-select')).click();
      await page.waitForSelector('li[role="option"]', { timeout: 10000 });
      await sleep(400);
      await clickText(page, 'li[role="option"]', '2026');
      await sleep(800);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Committed 2026'), { timeout: 20000 }).catch(() => console.warn('Committed 2026 not shown'));
      await (await page.$$('xpath/.//button[starts-with(normalize-space(.), "To decide within 90 days")]'))[0].click();
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('4 results'), { timeout: 20000 }).catch(() => console.warn('4 results not shown'));
      await sleep(1500);
    },
  },
  // IT contracts article (2026-10-17): decision panel after "Terminate" (nothing confirmed: the panel is left open as is).
  'contracts-cancel-2026-12-06': {
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await openSapContract(page);
      await clickText(page, 'button', 'Terminate');
      await page.waitForFunction(() => /lose this contract/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 });
      await sleep(1000);
    },
  },
  // IT contracts article (2026-10-17): budget coverage of the contracts list, 2026, Budget column, no filter.
  'contracts-budget-coverage-2026-12-06': {
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1000);
      // The year select is the first select of the page (label "Budget" is a bare text node, which pickSelect cannot reach).
      await (await page.$('.MuiSelect-select')).click();
      await page.waitForSelector('li[role="option"]', { timeout: 10000 });
      await sleep(400);
      await clickText(page, 'li[role="option"]', '2026');
      await sleep(800);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.includes('Committed 2026'), { timeout: 20000 }).catch(() => console.warn('Committed 2026 not shown'));
      // Budget and Gap columns sit beyond the right edge by default: hide Reference and Company to bring them in.
      await setColumns(page, { on: ['Budget 2026', 'Gap'], off: ['Reference', 'Company'] });
      await sleep(1500);
    },
  },
  // Release 26.10.6 (2026-10-23): technology versions, vulnerabilities, application and server impact. Read-only.
  'release-26-10-6-technology': {
    path: '/it/technologies/TEC-18/overview', // Microsoft SQL Server: versions with end-of-support dates
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /End of extended support/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
    },
  },
  'release-26-10-6-vulnerabilities': {
    path: '/it/vulnerabilities?view=list', // state "To review", severity first
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.waitForFunction(() => /Total: [\d,]+ rows/.test(document.querySelector('.ag-floating-bottom')?.textContent || ''), { timeout: 30000 }).catch(() => {});
      await sleep(1000);
    },
  },
  'release-26-10-6-application-vulnerabilities': {
    path: '/it/applications/APP-36/operations', // CheeseTrack: severe badge and a Vulnerabilities section across Tomcat, vSphere and SQL Server
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Vulnerabilities\s*\d+/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
    },
  },
  'release-26-10-6-server-down': {
    path: '/it/assets/AST-50/relations', // PAR-SQL-01: "If this server goes down", four tables
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /If this server goes down/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
    },
  },
  // Release 26.10.7 (2026-10-26): data access per person, and the hosted applications of a cluster. Read-only (nothing is saved).
  'release-26-10-7-user-data-access': {
    frame: 1280,
    path: '/admin/users?q=luca.ferrari%40formaggio-supremo.it', // Edit user > Data access: Luca Ferrari limited to Formaggio Supremo SRL, Edit
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1000);
      await page.click('.ag-pinned-right-cols-container .ag-row button, .ag-center-cols-container .ag-row button[aria-label]');
      await sleep(500);
      await clickText(page, '[role="menuitem"]', 'Data access');
      await page.waitForFunction(() => /With this access: \d+ budget lines/.test(document.querySelector('[role="dialog"]')?.innerText || ''), { timeout: 20000 });
      await sleep(1500);
    },
  },
  'release-26-10-7-admin-data-access': {
    frame: 1280,
    path: '/admin/data-access', // four limited people (Luca Ferrari, Jan Bakker, Ines Chevalier, Nadia Lemaire)
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Limited people: \d+/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1500);
      // Local test account of the dev tenant (limited, set up for QA): leave its row out and the counter at the four people of the demo.
      await page.evaluate(() => {
        for (const b of document.querySelectorAll('main tbody tr')) {
          if (/Claude/.test(b.innerText)) b.style.display = 'none';
        }
        for (const p of document.querySelectorAll('main p')) {
          const m = /^Limited people: (\d+)$/.exec(p.textContent.trim());
          if (m) p.textContent = `Limited people: ${Number(m[1]) - 1}`;
        }
      });
      await sleep(500);
    },
  },
  'release-26-10-7-cluster': {
    frame: 1440,
    path: '/it/assets/AST-52/operations', // PAR-SQL-CL01: members and hosted applications (CheeseTrack, Sage X3)
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Hosted applications/.test(document.querySelector('main')?.innerText || '') && /Sage X3/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
    },
  },
  // Clusters article (2026-11-02): Operations tab of the SQL Server cluster, members then hosted applications. Read-only.
  'clusters-operations-2026-11-02': {
    frame: 1600,
    path: '/it/assets/AST-52/operations', // PAR-SQL-CL01
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Hosted applications/.test(document.querySelector('main')?.innerText || '') && /Sage X3/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
      await hideDevBadge(page);
    },
  },
  // Clusters article (2026-11-02): the "Assign to the cluster?" question, opened from the Add assignment form of a
  // member (PAR-SQL-01). The dialogs are cancelled, nothing is created.
  'clusters-assign-2026-11-02': {
    frame: 1280,
    path: '/it/assets/AST-50/operations', // PAR-SQL-01, member of PAR-SQL-CL01
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Hosted applications/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
      await hideDevBadge(page);
      await clickText(page, 'button', 'Add assignment');
      await page.waitForSelector('[role="dialog"] input', { timeout: 10000 });
      await sleep(500);
      await page.click('[role="dialog"] input');
      await sleep(800);
      await page.keyboard.type('QualityLab', { delay: 80 });
      await sleep(2000);
      for (const opt of await page.$$('li[role="option"]')) {
        if ((await opt.evaluate((n) => n.textContent || '')).startsWith('QualityLab LIMS')) { await opt.click(); break; }
      }
      await sleep(1500);
      const [dep] = await page.$$('xpath/.//*[@role="dialog"]//*[normalize-space(text())="Deployment"]/following::*[contains(@class,"MuiSelect-select") or @role="combobox"][1]');
      if (dep) { await dep.click(); await page.waitForSelector('li[role="option"]', { timeout: 10000 }); await sleep(400); await page.click('li[role="option"]'); await sleep(800); } else console.warn('deployment select not found');
      const [role] = await page.$$('xpath/.//*[@role="dialog"]//*[normalize-space(text())="Role"]/following::*[contains(@class,"MuiSelect-select")][1]');
      if (role) { await role.click(); await page.waitForSelector('li[role="option"]', { timeout: 10000 }); await sleep(400); await clickText(page, 'li[role="option"]', 'Database server'); await sleep(800); } else console.warn('role select not found');
      await sleep(500);
      await clickText(page, 'button', 'Assign');
      await page.waitForFunction(() => /Assign to the cluster\?/.test(document.body.innerText), { timeout: 15000 }).catch(() => console.warn('question not shown'));
      await sleep(1000);
    },
  },
  // Clusters article (2026-11-02): "If this asset goes down" of a cluster member: the cluster is Degraded. Read-only.
  'clusters-impact-2026-11-02': {
    frame: 1280,
    path: '/it/assets/AST-50/dependencies', // PAR-SQL-01
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Degraded/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
      await hideDevBadge(page);
    },
  },
  // End-of-support article (2026-11-09): the Deadlines view at a 24-month horizon, all types. Read-only.
  'end-of-support-deadlines-2026-11-07': {
    frame: 1280,
    path: '/it/technologies/end-of-support?horizon=24',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1500);
      await hideDevBadge(page);
    },
  },
  // End-of-support article (2026-11-09): the same view with the panel of one row open (its servers and applications). Read-only.
  'end-of-support-impact-2026-11-07': {
    frame: 1280,
    path: '/it/technologies/end-of-support?horizon=24',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1500);
      const want = process.env.EOS_ROW || 'SUSE Linux Enterprise Server';
      const ok = await page.evaluate((want) => {
        const cell = [...document.querySelectorAll('.ag-center-cols-container .ag-cell[col-id="subject_name"]')].find((c) => c.innerText.replace(/\s+/g, ' ').includes(want));
        if (!cell) return false;
        cell.click();
        return true;
      }, want);
      if (!ok) console.warn(`row "${want}" not found`);
      await sleep(1200);
      await hideDevBadge(page);
    },
  },
  // End-of-support article (2026-11-09): the Missing data view. Read-only.
  'end-of-support-missing-data-2026-11-07': {
    frame: 1280,
    path: '/it/technologies/end-of-support?view=gaps',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1500);
      // Leftover QA machines on the dev tenant (test, v3-*) are not part of the Fromage fixture.
      await page.evaluate(() => {
        // The rows of the grid are placed one by one: those left close the gap.
        const rows = [...document.querySelectorAll('.ag-center-cols-container .ag-row')].sort((a, b) => a.getAttribute('row-index') - b.getAttribute('row-index'));
        const places = rows.map((row) => row.style.transform);
        const kept = rows.filter((row) => {
          const leftover = /(^|\s)(test|v3-)/.test(row.querySelector('[col-id="subject_name"]')?.innerText.trim() || '');
          if (leftover) row.remove();
          return !leftover;
        });
        kept.forEach((row, index) => { row.style.transform = places[index]; });
        // The dev workspace name was changed by a test on 2026-11-07; keep the header as on the other shots.
        const walker = document.createTreeWalker(document.querySelector('header') || document.body, NodeFilter.SHOW_TEXT);
        for (let n; (n = walker.nextNode());) if (n.nodeValue.trim() === 'Fromaaage') n.nodeValue = 'KANAP';
      });
      await hideDevBadge(page);
    },
  },
  // Release 26.12.5 article (2026-12-31): the inventory import of a sample file, questions then what will change.
  // Shows a file that is loaded and not applied yet (fromage-co: data loaded and applied on 2026-12-31).
  'inventory-import-review-2026-12-31': {
    frame: 1600,
    path: '/it/inventory',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /What will change/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
    },
  },
  // Release 26.12.5 and vulnerability management articles (2026-12-31): the updates to make, in order. Read-only.
  'vulnerabilities-updates-2026-12-31': {
    frame: 1440,
    path: '/it/vulnerabilities?view=updates',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.waitForFunction(() => /Not verified: \d/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
    },
  },
  // Release 26.12.5 article (2026-12-31): what handles each end of support (PRJ-17 late, REQ-5, PRJ-18 with a server left out). Read-only.
  'end-of-support-handled-by-2026-12-31': {
    frame: 1440,
    path: '/it/technologies/end-of-support?type=technology',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Ends too late/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(500);
    },
  },
  // Release 26.12.5 article (2026-12-31): a published document with changes the readers do not see yet. The first run
  // adds a sentence to DOC-52, saved by itself and left unpublished; the next ones only show it.
  'knowledge-unpublished-changes-2026-12-31': {
    frame: 1440,
    path: '/knowledge/DOC-52',
    waitFor: 'main',
    async prepare(page) {
      const sentence = 'Contractors need the approval of their contract owner as well.';
      const text = () => page.evaluate(() => document.querySelector('main')?.innerText || '');
      await page.waitForFunction(() => /are kindly redirected there/.test(document.querySelector('[contenteditable="true"]')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
      if (!(await text()).includes(sentence)) {
        const [paragraph] = await page.$$('xpath/.//*[@contenteditable="true"]//p[contains(., "kindly redirected there")]');
        const box = await paragraph.boundingBox();
        await page.mouse.click(box.x + 20, box.y + box.height - 8);
        await page.keyboard.press('End');
        await page.keyboard.type(` ${sentence}`, { delay: 15 });
        await sleep(6000);
      }
      await page.waitForFunction(() => /Publish\b/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 }).catch(() => console.warn('Publish button not seen'));
      await sleep(1000);
    },
  },
  // Vulnerability management article (2026-12-31): a Linux server, package by package. Read-only.
  'vulnerabilities-linux-server-2026-12-31': {
    frame: 1440,
    path: '/it/assets/AST-46/vulnerabilities', // PAR-APP-02, Ubuntu 24.04, created by the inventory import
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Linux packages to update/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(500);
    },
  },
  // Vulnerability management article (2026-12-31): a critical application (CheeseTrack), software by software. Read-only.
  'vulnerabilities-critical-application-2026-12-31': {
    frame: 1440,
    path: '/it/applications/APP-36/vulnerabilities',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Tracked software/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(500);
    },
  },
  // Incidents article (2026-10-26): journal tab of INC-28 (critical, resolved), dated notes plus severity and status changes. Read-only.
  'incidents-journal-2026-10-26': {
    frame: 1600,
    path: '/it/incidents/INC-28/journal',
    waitFor: 'main',
    async prepare(page) {
      await waitForWidgets(page);
      await page.waitForFunction(() => /severity|Severity/.test(document.querySelector('main')?.innerText || '') && /database/i.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => {});
      await sleep(1000);
      // Scroll the note composer out of the way so the dated entries (status change down to severity change) fill the frame.
      await page.evaluate(() => {
        const t = [...document.querySelectorAll('*')].find((n) => !n.children.length && n.textContent?.trim() === 'Status: In progress \u2192 Resolved');
        if (!t) return;
        let el = t.parentElement;
        while (el && el.scrollHeight <= el.clientHeight + 2) el = el.parentElement;
        if (!el) return;
        const top = t.getBoundingClientRect().top;
        const anchor = [...document.querySelectorAll('[role=tab],a,button')].find((n) => /^Journal/.test(n.textContent?.trim() || ''));
        const stop = (anchor?.getBoundingClientRect().bottom || 200) + 40;
        el.scrollBy(0, top - stop - 30);
      });
      await sleep(700);
    },
  },
  // Incidents article (2026-10-26, retaken after the relations tables were resized): relations tab of INC-28, linked assets, applications, technologies and suggestions. Read-only.
  'incidents-relations-2026-10-26': {
    frame: 1600,
    path: '/it/incidents/INC-28/relations',
    waitFor: 'main',
    async prepare(page) {
      await waitForWidgets(page);
      await page.waitForFunction(() => /QualityLab LIMS/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => {});
      await sleep(1000);
    },
  },
  // Incidents article (2026-10-26): overview tab of INC-28, description and incident review. Read-only.
  'incidents-review-2026-10-26': {
    frame: 1920,
    path: '/it/incidents/INC-28/overview',
    waitFor: 'main',
    async prepare(page) {
      await waitForWidgets(page);
      await page.waitForFunction(() => /Root cause/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => {});
      await sleep(1500);
    },
  },
  // Incidents article (2026-10-26): register filtered on Critical and Major, Resolved and Closed (leaves out the open test incident INC-43). Read-only; set filters separately (they persist).
  'incidents-register-2026-10-26': {
    frame: 1920,
    path: '/it/incidents?filters=%7B%22severity%22%3A%7B%22filterType%22%3A%22set%22%2C%22values%22%3A%5B%22critical%22%2C%22major%22%5D%7D%2C%22status%22%3A%7B%22filterType%22%3A%22set%22%2C%22values%22%3A%5B%22resolved%22%2C%22closed%22%5D%7D%7D',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.waitForFunction(() => /Total \(\d+\)/.test(document.body.innerText), { timeout: 30000 }).catch(() => {});
      await sleep(1000);
    },
  },
  // Technologies article (2026-10-29): "New technology" dialog open on the catalog, searched by editor ("oracle": five products, none adopted on Fromage). Read-only: nothing is created.
  'technologies-catalog-oracle-2026-10-29': {
    frame: 1280,
    path: '/it/technologies',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1000);
      await page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((n) => /New technology/.test(n.textContent || ''));
        b?.click();
      });
      await page.waitForSelector('input[aria-label="Search the catalog"], [role=dialog] input', { timeout: 15000 });
      await sleep(800);
      const input = await page.$('input[aria-label="Search the catalog"]') || await page.$('[role=dialog] input');
      await input.type(process.env.CATALOG_QUERY || 'oracle', { delay: 60 });
      await sleep(2500);
    },
  },
  // Technologies article (2026-10-29): overview tab with the versions table. Read-only.
  'technologies-versions-2026-10-29': {
    frame: 1920,
    path: '/it/technologies/TEC-5/overview',
    waitFor: 'main',
    async prepare(page) {
      await waitForWidgets(page);
      await page.waitForFunction(() => /22\.04/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => {});
      await sleep(1000);
    },
  },
  // Technologies article (2026-10-29): applications tab, hosted and declared rows. Read-only.
  'technologies-applications-2026-10-29': {
    frame: 1600,
    path: '/it/technologies/TEC-3/applications',
    waitFor: 'main',
    async prepare(page) {
      await waitForWidgets(page);
      await sleep(1500);
    },
  },
  // Technologies article (2026-10-29): relations tab of TEC-21 VMware vSphere, contract (Broadcom VMware ELA) and linked budget line BL-12. Read-only.
  'technologies-relations-vsphere-2026-10-29': {
    frame: 1280,
    path: '/it/technologies/TEC-21/relations',
    waitFor: 'main',
    async prepare(page) {
      await waitForWidgets(page);
      await sleep(1500);
    },
  },
  // Release 26.10.8 (2026-10-30): the History tab of a budget line, the last tab of the record.
  'history-budget-line-2026-10-30': {
    frame: 1440,
    path: '/ops/budget/BL-53/history',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /History/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => {});
      await sleep(2500);
    },
  },
  // Release 26.10.8: Plaid reads the history of a record (read only, nothing is written).
  'plaid-history-2026-10-30': {
    frame: 1920,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      await askPlaid(page, 'What changed on budget line BL-53 and who did it? Answer in English.', () => /BL-53/.test(document.querySelector('main')?.innerText || ''));
    },
  },
  // Release 26.10.8: the access denied page names the missing right. Run it with a reader account
  // (APP_EMAIL / APP_PASSWORD of a user without administration rights).
  'access-denied-2026-10-30': {
    frame: 1280,
    path: '/admin/users',
    waitFor: 'main',
    prepare: (page) => sleep(1500),
  },
  // Release 26.11.1: the question at the first opening of a trial workspace. Run it on a trial
  // tenant with sample data in English (guides-en on the local stack) whose `tenant_onboarding`
  // row was removed, with that tenant's administrator.
  'trial-first-opening-2026-11-08': {
    frame: 1440,
    path: '/',
    waitFor: '[role="dialog"]',
    prepare: (page) => sleep(1500),
  },
  // Release 26.11.1: the second question of the same dialog, once the budget is chosen.
  'trial-first-opening-start-2026-11-08': {
    frame: 1440,
    path: '/',
    waitFor: '[role="dialog"]',
    async prepare(page) {
      const [budget] = await page.$$('xpath/.//*[@role="dialog"]//button[contains(normalize-space(.), "The IT budget")]');
      await budget.click();
      await sleep(2000);
    },
  },
  // Release 26.11.1: the home page of a trial on the budget path with sample data (same tenant,
  // angle budget and mode example).
  'trial-first-steps-2026-11-08': {
    frame: 1440,
    path: '/',
    waitFor: 'main',
    prepare: waitForWidgets,
  },
  // Release 26.11.1: an application created at its title, still being created (Create and
  // Cancel in the header). Leaves the application in the workspace: cancel it afterwards.
  'create-at-title-2026-11-08': {
    frame: 1440,
    path: '/it/applications/new/overview',
    waitFor: 'main',
    async prepare(page) {
      await sleep(2500);
      await page.keyboard.type('Cave Climate Monitoring');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => !location.pathname.includes('/new/'), { timeout: 20000 }).catch(() => console.warn('still on /new'));
      await sleep(2500);
    },
  },
  // Release 26.11.1: Plaid maps an attached workbook onto the applications import
  // (scripts/fixtures/application-inventory.xlsx, six applications in a customer's own columns).
  'plaid-import-mapping-2026-11-08': {
    frame: 1920,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      // A trial workspace asks once for the consent to the included model's provider.
      await page.waitForFunction(() => document.querySelector('main textarea') || /I agree/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      const [consent] = await page.$$('xpath/.//main//label[contains(., "I agree")]//input[@type="checkbox"]');
      if (consent) await consent.click();
      await page.waitForSelector('textarea', { timeout: 30000 });
      const input = await page.$('input[type="file"]');
      await input.uploadFile(resolve('scripts/fixtures/application-inventory.xlsx'));
      await page.waitForFunction(() => /application-inventory/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 });
      await askPlaid(page, 'Import the applications of this workbook into KANAP.', () => /Approve/i.test(document.querySelector('main')?.innerText || ''));
    },
  },
  // Release 26.11.1: the same card once approved, with what the import created. Run it right
  // after plaid-import-mapping: it opens the conversation of that shot and approves its card.
  'plaid-import-result-2026-11-08': {
    frame: 1920,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      const title = 'Import the applications of this workbook into KANAP.';
      await page.waitForSelector('textarea', { timeout: 30000 });
      // The conversation list is open on a wide window and lists the conversation once loaded.
      await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 15000 }, title);
      const [conversation] = await page.$$(`xpath/.//*[normalize-space(text())="${title}"]`);
      await conversation.click();
      await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => b.innerText.trim() === 'Approve'), { timeout: 30000 });
      const [approve] = await page.$$('xpath/.//main//button[normalize-space(.)="Approve"]');
      await approve.click();
      await page.waitForFunction(() => !/Pending/.test(document.querySelector('main')?.innerText || '') && /created/i.test(document.querySelector('main')?.innerText || ''), { timeout: 120000 }).catch(() => console.warn('import result not seen'));
      await sleep(2000);
    },
  },
  // Release 26.11.9: Kad imports a workbook in a customer's own columns (scripts/fixtures/budget-lines-2027.xlsx) and
  // matches its values to what exists. The preview is left pending (nothing approved): reject the card afterwards.
  'kad-import-matches-2026-11-22': {
    frame: 1600,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      const title = 'Import this workbook into the budget lines.';
      if (has('reopen')) {
        await page.waitForSelector('textarea', { timeout: 30000 });
        await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 15000 }, title);
        const [conversation] = await page.$$(`xpath/.//*[normalize-space(text())="${title}"]`);
        await conversation.click();
        await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => b.innerText.trim() === 'Approve'), { timeout: 30000 });
      } else {
        await page.waitForFunction(() => document.querySelector('main textarea') || /I agree/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
        const [consent] = await page.$$('xpath/.//main//label[contains(., "I agree")]//input[@type="checkbox"]');
        if (consent) await consent.click();
        await page.waitForSelector('textarea', { timeout: 30000 });
        const input = await page.$('input[type="file"]');
        await input.uploadFile(resolve('scripts/fixtures/budget-lines-2027.xlsx'));
        await page.waitForFunction(() => /budget-lines-2027/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 });
        await askPlaid(page, title, () => /Approve/i.test(document.querySelector('main')?.innerText || ''));
        // Kad asks whether "Dell" is the existing supplier "Dell Technologies": the answer makes it propose the match.
        await askPlaid(page, 'Yes, Dell is Dell Technologies. Link them.', () => /Dell\s*(→|->)\s*Dell Technologies/.test(document.querySelector('main')?.innerText || ''));
      }
      await sleep(1500);
      await hideDevBadge(page);
      // Unfold "N values matched" in the preview and bring it to the top of the panel; the mouse goes back to the margin (no tooltip).
      const [matched] = await page.$$('xpath/.//*[contains(normalize-space(text()),"matched")]');
      await matched.click();
      await sleep(800);
      await matched.evaluate((el) => {
        let e = el;
        while (e && !(e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY === 'auto')) e = e.parentElement;
        e.scrollBy(0, el.getBoundingClientRect().top - e.getBoundingClientRect().top - 12);
      });
      // The chat shows the answer to the second message, the one that carries the match.
      await page.evaluate(() => {
        const you = [...document.querySelectorAll('main *')].filter((n) => !n.children.length && n.textContent?.trim() === 'You').pop();
        you?.scrollIntoView({ block: 'start' });
      });
      await page.mouse.move(5, 900);
      await sleep(800);
    },
  },
  // Release 26.11.9: Kad prepares a change on a whole selection of budget lines. The preview is left pending
  // (nothing approved): reject the card afterwards.
  'kad-bulk-change-2026-11-22': {
    frame: 1600,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      const title = 'Make Nadia Lemaire the IT owner of the budget lines of the supplier Fromatech Consulting.';
      if (has('reopen')) {
        await page.waitForSelector('textarea', { timeout: 30000 });
        await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 15000 }, title);
        const [conversation] = await page.$$(`xpath/.//*[normalize-space(text())="${title}"]`);
        await conversation.click();
        await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => b.innerText.trim() === 'Approve'), { timeout: 30000 });
      } else {
        await page.waitForFunction(() => document.querySelector('main textarea') || /I agree/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
        const [consent] = await page.$$('xpath/.//main//label[contains(., "I agree")]//input[@type="checkbox"]');
        if (consent) await consent.click();
        await askPlaid(page, title, () => /Approve/i.test(document.querySelector('main')?.innerText || ''));
      }
      await sleep(1500);
      await hideDevBadge(page);
      await page.mouse.move(5, 900);
      await sleep(800);
    },
  },
  // Release 26.11.9: "Change the selection" on the budget lines: the 16 enabled lines of Fromatech Consulting, all ticked,
  // IT owner to Nadia Lemaire (3 already have her). Nothing is confirmed: the dialog is cancelled after the shot (the
  // browser is closed, nothing saved).
  'bulk-edit-budget-lines-2026-11-22': {
    frame: 1440,
    path: `/ops/budget?filters=${encodeURIComponent(JSON.stringify({ supplier_name: { filterType: 'set', values: ['Fromatech Consulting'] } }))}`,
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.waitForFunction(() => /Total \(16 lines\)/.test(document.querySelector('.ag-floating-bottom')?.textContent || ''), { timeout: 30000 });
      await hideDevBadge(page);
      // Header checkbox of the list (the one MUI checkbox of the header row): ticks every row.
      const box = await page.$('.ag-header-cell[col-id="select"] input.PrivateSwitchBase-input');
      await box.evaluate((e) => e.click());
      await sleep(800);
      await page.click('button[aria-label^="Change the selection"]');
      await sleep(1200);
      await page.click('[role="dialog"] [role="combobox"]');
      await sleep(600);
      const [field] = await page.$$('xpath/.//li[@role="option"][normalize-space(.)="IT owner"]');
      await field.click();
      await sleep(800);
      await page.click('[role="dialog"] .MuiAutocomplete-root input');
      await page.keyboard.type('Nadia');
      await sleep(1500);
      const [person] = await page.$$('xpath/.//li[@role="option"][contains(normalize-space(.), "Nadia Lemaire")]');
      await person.click();
      await page.waitForFunction(() => /already have this value/.test(document.querySelector('[role="dialog"]')?.innerText || ''), { timeout: 20000 });
      await page.mouse.move(5, 900);
      await sleep(800);
    },
  },
  // Release 26.11.9: a contract page, its reference (CTR-n) in the header; read-only.
  'contract-reference-2026-11-22': {
    frame: 1280,
    path: '/ops/contracts',
    waitFor: 'main',
    async prepare(page) {
      await openContract(page, 'SAP Maintenance & Support');
      await hideDevBadge(page);
      await sleep(1200);
    },
  },
  // Release 26.12.4 and the interfaces article: the « Prices » interface (IF-FROMAGE-015, fromage-co only): SAP to the online shop
  // and the CRM through Talend, to Snowflake directly. Read-only.
  'interface-flow-2026-12-24': {
    frame: 1440,
    path: '/it/interfaces/INT-11/flow',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Snowflake/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await page.mouse.move(5, 700);
    },
  },
  // Two production instances, one per shop, with their deployments and jobs.
  'interface-instances-2026-12-24': {
    frame: 1920,
    path: '/it/interfaces/INT-11/environments',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Trade/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await page.mouse.move(5, 700);
    },
  },
  // One message with its Header and Line groups.
  'interface-mapping-2026-12-24': {
    frame: 1600,
    path: '/it/interfaces/INT-11/data-mapping',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Net price/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await page.mouse.move(5, 700);
    },
  },
  // Interface map, Flow view with the middleware shown, the "Prices" interface selected: its whole path highlighted, its panel open.
  'interface-map-flows-2026-12-24': {
    frame: 1600,
    path: '/it/interface-map?view=flows&middleware=1&focusInterfaceId=INT-11',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Prices/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(6000);
      await page.mouse.move(5, 700);
    },
  },
  // The window of the shared SAP_PRICES job: the interfaces that use it, its settings, its messages. Read-only on the page.
  'interface-job-2026-12-24': {
    frame: 1440,
    path: '/it/interfaces/INT-11/environments',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Trade/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
      const [card] = await page.$$('xpath/.//main//button[contains(., "SAP S/4HANA")] | .//main//*[@role="button"][contains(., "SAP S/4HANA")]');
      await card.click();
      await page.waitForSelector('[role=dialog] input', { timeout: 15000 });
      await sleep(1500);
      await page.click('[role=dialog] button[aria-label="Open the job · SAP_PRICES"]');
      await page.waitForFunction(() => /Used by/.test([...document.querySelectorAll('[role=dialog]')].map((d) => d.innerText).join()), { timeout: 15000 });
      await sleep(1500);
      await page.mouse.move(5, 700);
      if (has('dump')) console.log(await page.evaluate(() => [...document.querySelectorAll('[role=dialog]')].map((d) => d.innerText).join('\n---\n')));
    },
  },
  // Release 26.12.2: the Costs tab of a project in progress (PRJ-16 Cave Climate Digital Twin): frozen budget, actual, expected landing
  // and variance in the banner, then time by contract type, budget lines by nature, entered costs, total. Read-only on the page.
  'project-costs-2026-12-13': {
    frame: 1920,
    path: '/portfolio/projects/PRJ-16/costs',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Freeze|Budget|Expected/i.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(2500);
      await hideDevBadge(page);
      await page.mouse.move(5, 900);
      await sleep(800);
    },
  },
  // Release 26.12.2: a value of an analytics dimension (IT service > Email) with its linked fields in the Properties panel.
  'linked-values-2026-12-13': {
    frame: 1280,
    path: '/master-data/analytics/4f330935-b710-4e52-84f8-4d1af9de4bf0',
    waitFor: 'main',
    async prepare(page) {
      await sleep(2500);
      await hideDevBadge(page);
    },
  },
  // Release 26.12.2: the Deployments tab of an application with two production deployments, each reserved to a company, each with a server.
  'deployments-by-company-2026-12-13': {
    frame: 1280,
    path: '/it/applications/7ba96137-75d3-440d-88bc-6659dd6bcc5b/deployments',
    waitFor: 'main',
    async prepare(page) {
      await sleep(2500);
      await hideDevBadge(page);
      // The "n severe" badge comes from the technologies on PAR-APP-01 (shared with other applications): leave it out of the shot.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('main *')) {
          if (!el.children.length && /^\d+ severe$/.test(el.textContent?.trim() || '')) {
            let box = el;
            while (box.parentElement && box.parentElement.tagName !== 'MAIN' && box.parentElement.textContent.trim() === box.textContent.trim()) box = box.parentElement;
            box.style.display = 'none';
          }
        }
      });
    },
  },
  // Release 26.12.1: Copy budget columns, 2025 Budget -> 2026 Budget (+3 %, "Overwrite existing data"), preview filtered on
  // "To replace", the totals by currency at the foot of the grid. Never "Copy": the page is only read.
  'budget-copy-preview-2026-12-06': {
    frame: 1920,
    path: '/ops/operations/copy-budget',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await sleep(1000);
      await pickSelect(page, 'Source year', '2025');
      await pickSelect(page, 'Destination year', '2026');
      await pickSelect(page, 'Source column', 'Budget');
      await pickSelect(page, 'Destination column', 'Budget');
      const [pct] = await page.$$('xpath/.//*[normalize-space(text())="Percentage increase"]/following::input[1]');
      await pct.click({ clickCount: 3 });
      await page.keyboard.type('3');
      await page.click('.MuiSwitch-input'); // Overwrite existing data
      await page.waitForFunction(() => /replacing an existing amount/.test(document.querySelector('main')?.innerText || ''), { timeout: 60000 });
      await page.evaluate(() => {
        const chips = [...document.querySelectorAll('main [role="button"], main button')].filter((e) => /^To replace\s*\d+$/.test(e.textContent.trim()));
        chips[0]?.click();
      });
      await sleep(1500);
      await hideDevBadge(page);
      await page.mouse.move(5, 900);
      await sleep(800);
    },
  },
  // Release 26.12.1: the budget lines list with its "To check" column (hidden by default) shown. The account IT Consulting
  // (622100) has "Quantity and price entry" ticked (written once on the tenant), so its lines entered as a plain amount
  // read "Quantity and price"; the list is filtered on it and on IT Staff Augmentation, whose lines are entered by quantity and price.
  // (Column choice is kept in localStorage: with --frames, shoot one frame per run, or the second run toggles the columns back.)
  'budget-lines-to-check-2026-12-06': {
    frame: 1440,
    path: `/ops/budget?filters=${encodeURIComponent(JSON.stringify({ account_display: { filterType: 'set', values: ['621100 - IT Staff Augmentation', '622100 - IT Consulting'] } }))}&sort=account_display:DESC`,
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.waitForFunction(() => /Total \(42 lines\)/.test(document.querySelector('.ag-floating-bottom')?.textContent || ''), { timeout: 30000 });
      await sleep(2500);
      await clickText(page, 'button', 'Choose columns');
      await page.waitForSelector('.MuiPopover-paper', { timeout: 10000 });
      for (const label of ['To check', 'Paying company']) {
        await clickText(page, '.MuiPopover-paper label', label);
        await sleep(900);
      }
      await page.keyboard.press('Escape');
      await sleep(1500);
      await hideDevBadge(page);
      await page.mouse.move(5, 900);
      await sleep(800);
    },
  },
  // Release 26.12.1: a budget report (Top lines, OPEX) filtered on two cost centers (FR-BOU-100, FR-BOU-310) and one dimension
  // value (Cost pool: External labor); the cost center checklist is left open over the result. Read-only.
  'report-multi-filter-2026-12-06': {
    frame: 1920,
    path: '/ops/reports/top-opex?scope=opex',
    waitFor: 'main',
    async prepare(page) {
      await waitForReport(page);
      await sleep(1500);
      const open = async (label) => {
        const [combo] = await page.$$(`xpath/.//*[normalize-space(text())="${label}"]/following::*[@role="combobox"][1]`);
        await combo.click();
        await sleep(1200);
      };
      await open('Cost pool');
      await clickText(page, '[role="presentation"] li', 'External labor');
      await sleep(1200);
      await page.keyboard.press('Escape');
      await sleep(800);
      await open('Cost center');
      for (const code of ['FR-BOU-100', 'FR-BOU-310']) {
        const [row] = await page.$$(`xpath/.//li[contains(normalize-space(.), "${code} ·")]`);
        await row.click();
        await sleep(1500);
      }
      await hideDevBadge(page);
      await page.mouse.move(1700, 560);
      await sleep(1500);
    },
  },
  // Release 26.12.1: the budget Currencies settings page with its History panel open (one entry: allowed currencies, before -> after,
  // who, when; written when the tenant was set up). Read-only.
  'settings-history-2026-12-06': {
    frame: 1600,
    path: '/ops/operations/currency',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Exchange rates/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1000);
      await page.click('button[aria-label="History"]');
      await page.waitForFunction(() => /Allowed currencies:/.test(document.body.innerText), { timeout: 20000 });
      await hideDevBadge(page);
      await page.mouse.move(5, 900);
      await sleep(1200);
    },
  },
  // Release 26.12.1: the All settings page (Administration) searched on "API key", a setting name, not a page name: Connected apps
  // under My account, AI models and Integrations under Administration, each with its menu path in grey. Read-only.
  'all-settings-search-2026-12-06': {
    frame: 1280,
    path: '/admin/all-settings',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('main input[type="text"]', { timeout: 30000 });
      await sleep(1000);
      await page.type('main input[type="text"]', 'API key', { delay: 30 });
      await page.waitForFunction(() => /Connected apps[\s\S]*Integrations/.test(document.querySelector('main')?.innerText || ''), { timeout: 20000 });
      await hideDevBadge(page);
      await page.mouse.move(1500, 900);
      await sleep(1000);
    },
  },
  // Release 26.12.1: Kad prepares a bulk change on the applications of one category (Analytics, 4 applications): IT owner to
  // Nadia Lemaire, one row per application (before -> after); one application is unticked, so the card reads "3 kept of 4".
  // The card is left pending (nothing approved): reject it afterwards.
  'kad-bulk-card-2026-12-06': {
    frame: 1600,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      const title = 'Make Nadia Lemaire the IT owner of the applications in the Analytics category.';
      if (has('reopen')) {
        await page.waitForSelector('textarea', { timeout: 30000 });
        await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 15000 }, title);
        const [conversation] = await page.$$(`xpath/.//*[normalize-space(text())="${title}"]`);
        await conversation.click();
        await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => b.innerText.trim() === 'Approve'), { timeout: 30000 });
        // Fold the list of conversations, as after a fresh question.
        const toggle = await page.$('main button:has(svg[data-testid="MenuIcon"])');
        if (toggle && (await page.evaluate(() => /New conversation/.test(document.querySelector('main')?.innerText || '')))) {
          await toggle.click();
          await sleep(600);
        }
      } else {
        await page.waitForFunction(() => document.querySelector('main textarea') || /I agree/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
        const [consent] = await page.$$('xpath/.//main//label[contains(., "I agree")]//input[@type="checkbox"]');
        if (consent) await consent.click();
        await askPlaid(page, title, () => /Approve/i.test(document.querySelector('main')?.innerText || ''));
      }
      await sleep(1500);
      await hideDevBadge(page);
      // Untick one application (Cave Monitoring Dashboard): the card then reads "3 kept of 4".
      const [box] = await page.$$('xpath/.//*[contains(normalize-space(.), "APP-43")][.//input[@type="checkbox"]][not(.//*[contains(normalize-space(.), "APP-39")])]//input[@type="checkbox"]');
      await box.evaluate((e) => e.click());
      await page.waitForFunction(() => /3 kept of 4/.test(document.querySelector('main')?.innerText || ''), { timeout: 15000 });
      await page.mouse.move(5, 900);
      await sleep(800);
    },
  },
  'kad-import-inventory-2026-12-06': {
    frame: 1600,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      await openInventoryImport(page);
      // The question and its attachment at the top of the conversation, Kad's answer below.
      await page.evaluate(() => {
        const you = [...document.querySelectorAll('main *')].find((n) => !n.children.length && n.textContent?.trim() === 'You');
        you?.scrollIntoView({ block: 'start' });
      });
      await page.mouse.move(5, 900);
      await sleep(800);
    },
  },
  // Same card, lower part: the import check with its matched values unfolded, the two rows that look like an
  // existing application, and the three buttons. Run with --reopen after kad-import-inventory.
  'kad-import-lookalikes-2026-12-06': {
    frame: 1600,
    path: '/ai',
    waitFor: 'main',
    async prepare(page) {
      await openInventoryImport(page);
      // --link (once, writes a message): tells Kad which suppliers two short names stand for; its new preview marks them "Proposed by Kad".
      if (has('link')) {
        await askPlaid(page, 'Dell is Dell Technologies and Generix is Generix Group. Link them.', () => /Dell Technologies/.test(document.querySelector('main')?.innerText || ''));
        await sleep(1500);
      } else {
        await page.evaluate(() => {
          const you = [...document.querySelectorAll('main *')].filter((n) => !n.children.length && n.textContent?.trim() === 'You').pop();
          you?.scrollIntoView({ block: 'start' });
        });
      }
      const matched = (await page.$$('xpath/.//*[contains(normalize-space(text()),"values matched")]')).pop();
      await matched.click();
      await sleep(800);
      const [check] = await page.$$('xpath/.//*[normalize-space(text())="Import check"]');
      await check.evaluate((el) => {
        let e = el;
        while (e && !(e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY === 'auto')) e = e.parentElement;
        e.scrollBy(0, el.getBoundingClientRect().top - e.getBoundingClientRect().top - 12);
      });
      await page.mouse.move(5, 900);
      await sleep(800);
      if (has('dump')) {
        const text = await page.evaluate(() => document.querySelector('main').innerText);
        console.log(text.slice(text.lastIndexOf('Import check')));
      }
    },
  },
  // The budget file check of the list's own Import button (scripts/fixtures/budget-2027.xlsx, OPEX and CAPEX rows
  // in Kadratis columns). Nothing is loaded: the shot stops at the check.
  'budget-file-check-2026-12-06': {
    frame: 1600,
    path: '/ops/budget',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await clickText(page, 'button', 'Import');
      await page.waitForSelector('.MuiDialog-paper', { timeout: 15000 });
      const input = await page.waitForSelector('.MuiDialog-paper input[type="file"]', { timeout: 15000 });
      await input.uploadFile(resolve('scripts/fixtures/budget-2027.xlsx'));
      await page.waitForFunction(() => /Changes|Errors|Warnings/.test(document.querySelector('.MuiDialog-paper')?.innerText || ''), { timeout: 60000 });
      await sleep(2000);
      if (has('tick')) {
        const [box] = await page.$$('xpath/.//*[contains(@class,"MuiDialog-paper")]//label[contains(., "Create missing suppliers")]//input');
        if (box) await box.evaluate((e) => e.click());
        await sleep(3000);
      }
      const matched = (await page.$$('xpath/.//*[contains(@class,"MuiDialog-paper")]//*[contains(normalize-space(text()),"matched")]')).pop();
      if (matched) await matched.click();
      await sleep(800);
      await hideDevBadge(page);
      await page.mouse.move(5, 900);
      await sleep(800);
      if (has('dump')) console.log(await page.evaluate(() => document.querySelector('.MuiDialog-paper').innerText));
    },
  },
  // Release 26.11.1: the business process list as a tree with its ISO 9001 type (fromage fixture).
  'business-processes-tree-2026-11-08': {
    frame: 1440,
    path: '/master-data/business-processes',
    waitFor: '.ag-row',
    prepare: (page) => sleep(1500),
  },
  // Site pages Portfolio, IT landscape and Knowledge (retaken 2026-11-09 for the Kadratis rename; first shot in May 2026 at 1440 x 900,
  // frame 1440 keeps the same window). Read-only.
  'portfolio-capacity': {
    frame: 1440,
    path: '/portfolio/reports/capacity-heatmap',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Contributor capacity/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1500);
    },
  },
  'portfolio-project-timeline': {
    frame: 1440,
    path: '/portfolio/projects/PRJ-3/timeline', // Fromage-as-a-Service
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Phases/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1500);
    },
  },
  'portfolio-request-scoring': {
    frame: 1440,
    path: '/portfolio/requests/REQ-1/scoring', // AI Cheese Grading
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Evaluation criteria/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1500);
    },
  },
  'portfolio-request-summary': {
    frame: 1440,
    path: '/portfolio/requests/REQ-1/summary',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Purpose/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(2000);
    },
  },
  'it-interface-technical': {
    frame: 1440,
    path: '/it/interfaces/INT-10/flow', // Talend -> Snowflake; the former Technical tab is the Flow tab (logical flow and leg template)
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Leg template/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      await sleep(1500);
    },
  },
  'it-interface-map': {
    frame: 1440,
    path: '/it/interface-map',
    waitFor: 'main',
    async prepare(page) {
      // The map is a force layout: wait for the nodes, switch middleware on, then let the simulation settle.
      await page.waitForFunction(() => /1 interface/.test(document.querySelector('main')?.innerText || ''), { timeout: 40000 });
      const [sw] = await page.$$('xpath/.//main//label[contains(normalize-space(.), "Show middleware")]//input[@type="checkbox"]');
      if (sw && !(await sw.evaluate((n) => n.checked))) { await sw.click(); await sleep(1500); }
      await sleep(Number(process.env.MAP_SETTLE_MS || 15000));
      // The map opens at 100 %: zoom out to see the whole graph (button steps).
      for (let i = 0; i < Number(process.env.MAP_ZOOM_OUT || 4); i++) {
        await page.click('button[aria-label="Zoom out"]').catch(() => console.warn('zoom out button not found'));
        await sleep(500);
      }
      await page.mouse.move(700, 700); // off the toolbar: no "Zoom out" tooltip in the shot
      await sleep(2000);
    },
  },
  // The dev tenant's lists carry test rows after the Fromage fixture: sorted by reference (ascending), the first rows are the fixture's own.
  'it-applications': {
    frame: 1440,
    path: '/it/applications',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.click('.ag-header-cell[col-id="sequential_id"] .ag-header-cell-label').catch(() => console.warn('# header not found'));
      await sleep(1500);
    },
  },
  'it-assets': {
    frame: 1440,
    path: '/it/assets',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 60000 });
      await page.click('.ag-header-cell[col-id="asset_reference"] .ag-header-cell-label').catch(() => console.warn('# header not found'));
      await sleep(1500);
    },
  },
  'knowledge-library': {
    frame: 1440,
    path: '/knowledge',
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => b.textContent?.trim() === 'Managed Docs'), { timeout: 30000 });
      await clickText(page, 'main button', 'Managed Docs');
      await page.waitForSelector('.ag-center-cols-container .ag-row', { timeout: 30000 });
      await sleep(1500);
      // The generated documents sit in the folders (Requests, Projects, Interfaces, Applications, Assets), not at the library root.
      await clickText(page, 'main *', process.env.KNOWLEDGE_FOLDER || 'Applications');
      await page.waitForFunction(() => /[A-Z]{3}-\d+ - /.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 }).catch(() => console.warn('no generated documents'));
      await sleep(2000);
    },
  },
  'knowledge-document': {
    frame: 1440,
    path: `/knowledge/${process.env.KNOWLEDGE_DOC || 'DOC-27'}`, // was DOC-42 (APP-48 AS/400 Order Management): that document is gone, DOC-42 is now a Service Desk document
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Published/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      // The side panel opens by default: fold it, as on the document view of the earlier shot.
      const fold = await page.$('main button:has(svg[data-testid="ChevronRightIcon"]), button:has(svg[data-testid="ChevronRightIcon"])');
      if (fold) await fold.click(); else console.warn('side panel fold button not found');
      await sleep(1500);
    },
  },
  'knowledge-editor': {
    frame: 1440,
    // Was DOC-42 (APP-48 AS/400 Order Management, one line of text) on the fromage tenant. Default: the INC-3 incident
    // review of the fixture (headings, lists), DOC-43 on a tenant loaded from scratch (fromage-co, 2026-11-09).
    path: `/knowledge/${process.env.KNOWLEDGE_EDIT_DOC || 'DOC-43'}`,
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Published/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      // Edit mode is local to the page until Save: nothing is saved, the browser closes after the shot.
      await clickText(page, 'button', 'Edit');
      await page.waitForSelector('[contenteditable="true"]', { timeout: 20000 });
      await sleep(2000);
    },
  },
  'knowledge-linked-entities': {
    frame: 1440,
    path: '/knowledge/DOC-27', // REQ-3 Cave Climate Digital Twin, Risks & Mitigations (was REQ-4 Automated Inventory Counting)
    waitFor: 'main',
    async prepare(page) {
      await page.waitForFunction(() => /Published/.test(document.querySelector('main')?.innerText || ''), { timeout: 30000 });
      // The Properties panel is open by default: open the Relations section and scroll the panel down to it.
      await page.waitForSelector('xpath/.//*[normalize-space(text())="Relations"]', { timeout: 30000 });
      const [rel] = await page.$$('xpath/.//*[normalize-space(text())="Relations"]');
      if (rel) { await rel.evaluate((n) => n.scrollIntoView({ block: 'center' })); await sleep(500); await rel.click(); await sleep(1000); }
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('*')) {
          if (el.scrollHeight > el.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.innerText.includes('Contributors')) el.scrollTop = el.scrollHeight;
        }
      });
      await sleep(1500);
    },
  },
};
PAGES['chargeback-company-2026-10-13'] = PAGES['chargeback-company'];

// Flags that take a value, so their value is not read as a shot name.
const VALUE_FLAGS = ['base', 'out', 'theme', 'width', 'height', 'scale', 'lang', 'staffing-item', 'hide', 'cols-off', 'frame', 'frames', 'conversation'];
const positional = args.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1]?.slice(2)));
// A positional starting with "/" is an ad-hoc path, saved as path-<slug>.png (for scouting).
const adHoc = (p) => [`path-${p.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}`, { path: p, waitFor: 'main' }];
const selected = has('all') || positional.length === 0
  ? PAGES
  : Object.fromEntries(
      positional.filter((k) => PAGES[k] || k.startsWith('/')).map((k) => (k.startsWith('/') ? adHoc(k) : [k, PAGES[k]])),
    );

mkdirSync(OUT_DIR, { recursive: true });

// Behind an outbound proxy (CI, sandboxes), chromium needs it passed explicitly.
// Credentials embedded in the URL go through page.authenticate(), which chromium
// does not read from --proxy-server. A MITM proxy also means its CA is unknown
// to chromium, hence --ignore-certificate-errors (screenshots only).
const PROXY_URL = (() => {
  const raw = process.env.HTTPS_PROXY || process.env.https_proxy || '';
  try { return raw ? new URL(raw) : null; } catch { return null; }
})();
const browser = await puppeteer.launch({
  executablePath: CHROME_PATH,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    ...(PROXY_URL
      ? [`--proxy-server=${PROXY_URL.protocol}//${PROXY_URL.host}`, '--ignore-certificate-errors']
      : []),
  ],
});

try {
  const page = await browser.newPage();
  if (PROXY_URL?.username) {
    await page.authenticate({
      username: decodeURIComponent(PROXY_URL.username),
      password: decodeURIComponent(PROXY_URL.password),
    });
  }
  await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: SCALE });

  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    // The dev stack's top bar names the build it runs (DevBuildIndicator): without its file it
    // shows nothing.
    if (/\/dev-build\.json(\?|$)/.test(req.url())) return req.respond({ status: 404, contentType: 'text/plain', body: '' });
    // The profile language wins over localStorage: with --lang, rewrite it in the
    // /auth/me answer for this browser only (the account itself is untouched).
    if (!LANG || !/\/api\/auth\/me(\?|$)/.test(req.url()) || req.method() !== 'GET') return req.continue();
    try {
      const res = await fetch(req.url(), { headers: req.headers() });
      const body = await res.json();
      if (body?.profile) body.profile.locale = LANG;
      await req.respond({ status: res.status, contentType: 'application/json', body: JSON.stringify(body) });
    } catch {
      await req.continue();
    }
  });

  if (has('inspect-fixed')) {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.evaluate((theme) => window.localStorage.setItem('themeMode', theme), THEME);
    await page.type('input[type="text"]', EMAIL);
    await page.type('input[type="password"]', PASSWORD);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 30000 }).catch(() => {}),
      page.click('button[type="submit"]'),
    ]);
    const found = await page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((el) => {
          const cs = getComputedStyle(el);
          if (cs.position !== 'fixed' && cs.position !== 'sticky') return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.bottom > innerHeight - 220 && r.right > innerWidth - 220;
        })
        .map((el) => ({
          tag: el.tagName.toLowerCase(),
          cls: el.className?.toString?.().slice(0, 120),
          label: el.getAttribute('aria-label'),
          text: (el.textContent || '').trim().slice(0, 60),
        })),
    );
    console.log(JSON.stringify(found, null, 2));
    await browser.close();
    process.exit(0);
  }

  // Sign in once; the SPA keeps the token for the whole run.
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.evaluate((theme) => window.localStorage.setItem('themeMode', theme), THEME);
  await page.evaluate((theme) => document.documentElement.setAttribute('data-theme', theme), THEME);
  if (LANG) await page.evaluate((lang) => window.localStorage.setItem('kanap_language', lang), LANG);
  await page.type('input[type="text"]', EMAIL);
  await page.type('input[type="password"]', PASSWORD);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 30000 }).catch(() => {}),
    page.click('button[type="submit"]'),
  ]);
  await sleep(1500);
  if (page.url().includes('/login')) {
    throw new Error(`Login failed, still on ${page.url()}`);
  }
  console.log(`logged in as ${EMAIL} (${page.url()})`);

  // Keep the shot clean: the dev build mounts the TanStack Query devtools button.
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '.tsqd-open-btn-container{display:none!important}';
    document.head.appendChild(style);
  });

  for (const [name, def] of Object.entries(selected)) {
    // Open the listed records first; each one writes a fresh entry to the
    // kanap-recent-views:* localStorage key once its data has loaded.
    for (const path of def.visit || []) {
      const since = Date.now();
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page
        .waitForFunction(
          (t0) =>
            Object.keys(localStorage)
              .filter((k) => k.startsWith('kanap-recent-views:'))
              .some((k) => (JSON.parse(localStorage.getItem(k) || '[]')[0]?.viewedAt || 0) >= t0),
          { timeout: 20000 },
          since,
        )
        .catch(() => console.warn(`not recorded as recently viewed: ${path}`));
    }
    // domcontentloaded + explicit wait: the SPA keeps polling, so networkidle0
    // never reliably settles.
    // --frames shoots every candidate frame (name@1600.png...) to pick the most
    // readable one; otherwise the shot's own frame, else the run's viewport.
    const frames = FRAMES.length ? FRAMES : [FRAME || def.frame || 0];
    for (const frame of frames) {
      await page.setViewport(frame ? frameViewport(frame) : { width: WIDTH, height: HEIGHT, deviceScaleFactor: SCALE });
      await page.goto(`${BASE}${def.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector(def.waitFor || 'main', { timeout: 20000 }).catch(() => {});
      // Re-apply the theme + hide rules after a full navigation.
      await page.evaluate((theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        const style = document.createElement('style');
        style.textContent = '.tsqd-open-btn-container{display:none!important}';
        document.head.appendChild(style);
      }, THEME);
      if (def.prepare) await def.prepare(page);
      await sleep(2500); // let charts and AG Grid settle
      const out = `${OUT_DIR}/${name}${FRAMES.length ? `@${frame}` : ''}.png`;
      await page.screenshot({ path: out, fullPage: has('full') });
      console.log(out);
    }
  }
} finally {
  await browser.close();
}
