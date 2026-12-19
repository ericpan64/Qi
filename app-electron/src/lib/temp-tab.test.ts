import { describe, expect, it } from 'vitest';
import type { PresetSite } from '@/shared/schema';
import { fitTempPages, freeShortcuts, placeTempPage, tempCapacity, toTempUrl, type TempPage } from './temp-tab';

const SEARCH = 'https://search.test/?q={query}';
const site = (shortcut: number): PresetSite => ({ id: `s${shortcut}`, label: '', url: '', shortcut });
const page = (id: string, openedAt: number): TempPage => ({ id, url: `https://${id}.test`, openedAt });

describe('toTempUrl', () => {
  it.each([
    ['https://a.dev/x', 'https://a.dev/x'],
    ['example.com/docs', 'https://example.com/docs'],
    ['localhost:3000', 'http://localhost:3000'],
    ['192.168.1.4/admin', 'http://192.168.1.4/admin'],
    ['rust iterators', 'https://search.test/?q=rust%20iterators'],
    ['react', 'https://search.test/?q=react'],
  ])('turns %j into %j', (input, url) => {
    expect(toTempUrl(input, SEARCH)).toBe(url);
  });

  it('returns null for blank input', () => {
    expect(toTempUrl('   ', SEARCH)).toBeNull();
  });
});

describe('temporary tab slots', () => {
  it('uses the Cmd+digits no favorite holds, capped at three', () => {
    expect(freeShortcuts([site(1), site(3)])).toEqual([2, 4, 5, 6, 7, 8, 9]);
    expect(tempCapacity([site(1), site(3)])).toBe(3);
    expect(tempCapacity([1, 2, 3, 4, 5, 6, 7, 8].map(site))).toBe(1);
  });

  it('adds a page while under the cap, then replaces the least recently opened', () => {
    const two = placeTempPage([page('a', 1)], page('b', 2), 2);
    expect(two.map((p) => p.id)).toEqual(['a', 'b']);
    expect(placeTempPage(two, page('c', 3), 2).map((p) => p.id)).toEqual(['c', 'b']);
  });

  it('replaces the named slot in place', () => {
    expect(placeTempPage([page('a', 1), page('b', 2)], page('c', 3), 3, 'b').map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('closes the oldest pages when the cap shrinks', () => {
    const pages = [page('a', 3), page('b', 1), page('c', 2)];
    expect(fitTempPages(pages, 2).map((p) => p.id)).toEqual(['a', 'c']);
    expect(fitTempPages(pages, 3)).toBe(pages);
  });
});
