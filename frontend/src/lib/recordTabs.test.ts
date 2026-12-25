import { describe, expect, it } from 'vitest';
import routes from '../App.tsx?raw';
import { RECORD_PAGES, withDefaultTab, withoutDefaultTab } from './recordTabs';

describe('withDefaultTab', () => {
  it('writes the default tab of the page, before the query and the hash', () => {
    expect(withDefaultTab('/it/applications/APP-4')).toBe('/it/applications/APP-4/overview');
    expect(withDefaultTab('/portfolio/projects/PRJ-3?sort=name:ASC')).toBe('/portfolio/projects/PRJ-3/summary?sort=name:ASC');
    expect(withDefaultTab('/portfolio/contributors/MEM-2#top')).toBe('/portfolio/contributors/MEM-2/general#top');
  });

  it.each([
    '/it/applications/APP-4/relations', '/it/applications/new', '/it/applications', '/knowledge/DOC-5',
    '/master-data/accounts/a-1', '/portfolio/planning?view=board', 'https://example.com/it/applications/APP-4',
  ])('leaves %s as it is', (path) => {
    expect(withDefaultTab(path)).toBe(path);
  });
});

describe('withoutDefaultTab', () => {
  it('takes the default tab out, and keeps another one', () => {
    expect(withoutDefaultTab('/portfolio/requests/REQ-7/summary')).toBe('/portfolio/requests/REQ-7');
    expect(withoutDefaultTab('/portfolio/tasks/T-1/overview?a=1')).toBe('/portfolio/tasks/T-1?a=1');
    expect(withoutDefaultTab('/portfolio/projects/PRJ-3/costs')).toBe('/portfolio/projects/PRJ-3/costs');
  });
});

describe('RECORD_PAGES', () => {
  // An address without a tab is an ordinary opening on every one of these pages: it needs its route.
  it.each(Object.values(RECORD_PAGES).map((page) => page.path))('%s has its two routes, without and with a tab', (path) => {
    expect(routes).toMatch(new RegExp(`path="${path}/:(id|ref)"`));
    expect(routes).toMatch(new RegExp(`path="${path}/:(id|ref)/:tab"`));
  });
});
