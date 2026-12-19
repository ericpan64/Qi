import { z } from 'zod';

// A real YYYY-MM-DD day. The shape alone admits days like 2024-02-31, which Date rolls into
// the next month while the overdue check still compares the raw string.
export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export const CalendarDaySchema = z.string().refine(isCalendarDay, 'Not a calendar day (YYYY-MM-DD)');

// Where a temporary tab sends a query that isn't a URL; {query} marks the search terms
export const SearchUrlSchema = z
  .string()
  .regex(/^https?:\/\//i, 'Search URL must start with http(s)://')
  .includes('{query}', { message: 'Search URL must contain {query}' });

export const DEFAULT_SEARCH_URL = 'https://duckduckgo.com/?q={query}';

export const PresetSiteSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  url: z.string(),
  shortcut: z.union([z.number(), z.string()]),
});

export const WindowSizesSchema = z.object({
  leftWidth: z.number(),
  rightWidth: z.number(),
  topHeight: z.number(),
  bottomHeight: z.number(),
});

export const NoteTabSchema = z.object({
  id: z.string().min(1),
  // User-chosen label; falls back to the id when unset
  name: z.string().optional(),
  content: z.string(),
});

export const ListItemSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  done: z.boolean(),
});

export const QiListSchema = z.object({
  id: z.string().min(1),
  goal: z.string(),
  items: z.array(ListItemSchema),
  createdAt: z.number(),
  targetDate: CalendarDaySchema.optional(),
  // Set when every item is done. Adding items later leaves it; unchecking one clears it.
  completedAt: z.number().optional(),
});

export const StoreDataSchema = z.object({
  websites: z.array(PresetSiteSchema),
  windowSizes: WindowSizesSchema,
  scratchTabs: z.array(NoteTabSchema).min(1),
  // Highest note tab number ever issued, so a closed tab's number is never reused
  lastTabNumber: z.number().int().nonnegative(),
  lists: z.array(QiListSchema),
  searchUrl: SearchUrlSchema,
});

export const StashEntrySchema = z.object({
  name: z.string(),
  size: z.number(),
  mtime: z.number(),
  snippet: z.string().optional(),
});

export type PresetSite = z.infer<typeof PresetSiteSchema>;
export type WindowSizes = z.infer<typeof WindowSizesSchema>;
export type NoteTab = z.infer<typeof NoteTabSchema>;
export type ListItem = z.infer<typeof ListItemSchema>;
export type QiList = z.infer<typeof QiListSchema>;
export type StoreData = z.infer<typeof StoreDataSchema>;
export type StashEntry = z.infer<typeof StashEntrySchema>;
