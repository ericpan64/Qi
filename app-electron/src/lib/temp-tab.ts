import type { PresetSite } from "../App"

export const DEFAULT_SEARCH_URL = "https://duckduckgo.com/?q={query}"

// Turn what was typed into the new-tab input into a page to load: a URL as given, a bare
// domain over https, and anything else as a search.
export function toTempUrl(text: string, searchUrl: string): string | null {
  const input = text.trim()
  if (!input) return null
  if (/^https?:\/\//i.test(input)) return input
  if (/\s/.test(input)) return searchUrl.replace("{query}", encodeURIComponent(input))
  // Local addresses rarely serve https, so they get http
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?([/?#].*)?$/i.test(input)) return `http://${input}`
  if (/^[^/:]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(input)) return `https://${input}`
  return searchUrl.replace("{query}", encodeURIComponent(input))
}

export const MAX_TEMP_TABS = 3

// An unsaved page after the favorites. openedAt decides which page makes way when all slots
// are used. A page loaded into a slot gets a new id, so it starts with a fresh webview.
export interface TempPage {
  id: string
  url: string
  openedAt: number
}

// The Cmd+digits no favorite uses, lowest first
export function freeShortcuts(sites: PresetSite[]): number[] {
  const used = new Set(sites.map((s) => s.shortcut))
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => !used.has(n))
}

// Temporary tabs need a free Cmd+digit each, and there are never more than MAX_TEMP_TABS
export function tempCapacity(sites: PresetSite[]): number {
  return Math.min(MAX_TEMP_TABS, freeShortcuts(sites).length)
}

const leastRecent = (temps: TempPage[]) => temps.reduce((a, b) => (b.openedAt < a.openedAt ? b : a))
export const mostRecent = (temps: TempPage[]) => temps.reduce((a, b) => (b.openedAt > a.openedAt ? b : a))

// Put a page in a slot: the one named, else a new slot while under the cap, else the slot of the
// least recently opened page. Replacing in place keeps every other tab's Cmd+digit.
export function placeTempPage(temps: TempPage[], page: TempPage, cap: number, replaceId?: string): TempPage[] {
  if (cap <= 0) return temps
  const target = replaceId ?? (temps.length < cap ? undefined : leastRecent(temps).id)
  if (target === undefined) return [...temps, page]
  return temps.map((t) => (t.id === target ? page : t))
}

// Close the least recently opened pages that no longer fit. Returns the same array when all fit.
export function fitTempPages(temps: TempPage[], cap: number): TempPage[] {
  if (temps.length <= cap) return temps
  const keep = new Set([...temps].sort((a, b) => b.openedAt - a.openedAt).slice(0, Math.max(cap, 0)).map((t) => t.id))
  return temps.filter((t) => keep.has(t.id))
}

export const hostname = (url: string) => {
  try { return new URL(url).hostname } catch { return url }
}
