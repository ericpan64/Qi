import { z } from "zod"
import {
  CalendarDaySchema,
  DEFAULT_SEARCH_URL,
  SearchUrlSchema,
  type NoteTab,
  type QiList,
  type StoreData,
} from "./schema"

export const DEFAULT_STORE: StoreData = {
  websites: [],
  windowSizes: { leftWidth: 60, rightWidth: 60, topHeight: 60, bottomHeight: 60 },
  scratchTabs: [{ id: "_1", content: "" }],
  lastTabNumber: 1,
  lists: [],
  searchUrl: DEFAULT_SEARCH_URL,
}

const tabNumber = (id: string) => {
  if (!/^_\d+$/.test(id)) return 0
  const value = Number(id.slice(1))
  return Number.isSafeInteger(value) ? value : 0
}

export const maxTabNumber = (tabs: NoteTab[]) => tabs.reduce((max, t) => Math.max(max, tabNumber(t.id)), 0)

// Keep the entries of an array that parse, so one hand-edited entry can't discard the rest
const entries = <T extends z.ZodType>(item: T) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((raw) =>
      raw.flatMap((value) => {
        const result = item.safeParse(value)
        return result.success ? [result.data as z.output<T>] : []
      }),
    )

const optionalString = z.string().min(1).optional().catch(undefined)
const optionalNumber = z.number().optional().catch(undefined)

// Older stores used "name" instead of "label" and could miss "id" or "shortcut"
const StoredSite = z.object({
  id: optionalString,
  label: optionalString,
  name: optionalString,
  url: z.string().catch(""),
  shortcut: z.union([z.number(), z.string()]).optional().catch(undefined),
})

// Older stores suffixed each key with "Percent"
const StoredWindowSizes = z
  .object({
    leftWidth: optionalNumber,
    rightWidth: optionalNumber,
    topHeight: optionalNumber,
    bottomHeight: optionalNumber,
    leftWidthPercent: optionalNumber,
    rightWidthPercent: optionalNumber,
    topHeightPercent: optionalNumber,
    bottomHeightPercent: optionalNumber,
  })
  .catch({})
  .transform((ws) => {
    const d = DEFAULT_STORE.windowSizes
    return {
      leftWidth: ws.leftWidth ?? ws.leftWidthPercent ?? d.leftWidth,
      rightWidth: ws.rightWidth ?? ws.rightWidthPercent ?? d.rightWidth,
      topHeight: ws.topHeight ?? ws.topHeightPercent ?? d.topHeight,
      bottomHeight: ws.bottomHeight ?? ws.bottomHeightPercent ?? d.bottomHeight,
    }
  })

const StoredTab = z.object({
  id: optionalString,
  name: z.string().optional().catch(undefined),
  content: z.string().catch(""),
})

const StoredList = z.object({
  id: optionalString,
  goal: z.string().catch(""),
  createdAt: z.number().optional().catch(undefined),
  targetDate: CalendarDaySchema.optional().catch(undefined),
  completedAt: z.number().refine(Number.isFinite).optional().catch(undefined),
  items: entries(z.object({ id: optionalString, text: z.string().catch(""), done: z.boolean().catch(false) })),
})

const StoredFile = z
  .object({
    websites: entries(StoredSite),
    windowSizes: StoredWindowSizes,
    scratchTabs: entries(StoredTab),
    lastTabNumber: z.number().int().nonnegative().catch(0),
    lists: entries(StoredList),
    searchUrl: SearchUrlSchema.catch(DEFAULT_SEARCH_URL),
  })
  .catch({
    websites: [],
    windowSizes: DEFAULT_STORE.windowSizes,
    scratchTabs: [],
    lastTabNumber: 0,
    lists: [],
    searchUrl: DEFAULT_SEARCH_URL,
  })

// Note tabs number their ids "_1", "_2", ... Older versions numbered by tab count, which could
// repeat an id, so a tab with no id, or one an earlier tab already uses, gets the next free number.
function repairTabs(tabs: z.output<typeof StoredTab>[]): NoteTab[] {
  if (tabs.length === 0) return DEFAULT_STORE.scratchTabs
  const seen = new Set<string>()
  let last = Math.max(0, ...tabs.map((t) => (t.id ? tabNumber(t.id) : 0)))
  return tabs.map((tab) => {
    const id = tab.id && !seen.has(tab.id) ? tab.id : `_${++last}`
    seen.add(id)
    return { id, content: tab.content, ...(tab.name !== undefined ? { name: tab.name } : {}) }
  })
}

// Website ids must be unique: rename, remove, and selection all key off id, so a duplicate
// would act on every site sharing it.
function repairWebsites(websites: z.output<typeof StoredSite>[]): StoreData["websites"] {
  const seen = new Set<string>()
  return websites.map((w, i) => {
    const id = w.id && !seen.has(w.id) ? w.id : crypto.randomUUID()
    seen.add(id)
    return {
      id,
      label: w.label ?? w.name ?? "",
      url: w.url,
      shortcut: w.shortcut ?? i + 1,
    }
  })
}

// List and item ids must be unique: the view selects, updates, and deletes by id, so a duplicate
// would act on every list (or item) sharing it.
function repairLists(lists: z.output<typeof StoredList>[], now: number): QiList[] {
  const seen = new Set<string>()
  const uniqueId = (id: string | undefined): string => {
    const next = id && !seen.has(id) ? id : crypto.randomUUID()
    seen.add(next)
    return next
  }
  return lists.map((l) => ({
    id: uniqueId(l.id),
    goal: l.goal,
    createdAt: l.createdAt ?? now,
    ...(l.targetDate !== undefined ? { targetDate: l.targetDate } : {}),
    ...(l.completedAt !== undefined ? { completedAt: l.completedAt } : {}),
    items: l.items.map((i) => ({ id: uniqueId(i.id), text: i.text, done: i.done })),
  }))
}

// Read a parsed qi-data.json into a valid store. Hand edits and older formats are repaired field
// by field rather than rejected, so a typo in one entry never costs the user the rest.
export function parseStoreFile(json: unknown, now = Date.now()): StoreData {
  const file = StoredFile.parse(json)
  const scratchTabs = repairTabs(file.scratchTabs)
  return {
    websites: repairWebsites(file.websites),
    windowSizes: file.windowSizes,
    scratchTabs,
    lastTabNumber: Math.max(file.lastTabNumber, maxTabNumber(scratchTabs)),
    lists: repairLists(file.lists, now),
    searchUrl: file.searchUrl,
  }
}
