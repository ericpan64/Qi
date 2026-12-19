import { describe, expect, it } from "vitest"
import { StoreDataSchema } from "./schema"
import { DEFAULT_STORE, parseStoreFile } from "./store-file"

const NOW = 1_700_000_000_000
const parse = (json: unknown) => parseStoreFile(json, NOW)

describe("parseStoreFile", () => {
  it.each([null, 5, "text", [], {}])("reads %j as the default store", (json) => {
    expect(parse(json)).toEqual(DEFAULT_STORE)
  })

  it("always returns a store that passes the strict schema", () => {
    const messy = {
      websites: [null, { name: "Old" }, "x"],
      windowSizes: null,
      scratchTabs: [{ id: "_1" }, { id: "_1", content: 5 }],
      lists: [{ items: [{}, 3] }, "x"],
      searchUrl: "ftp://nope",
      lastTabNumber: -4,
    }
    expect(StoreDataSchema.safeParse(parse(messy)).success).toBe(true)
  })

  describe("websites", () => {
    it("upgrades legacy entries and drops ones that are not objects", () => {
      const { websites } = parse({
        websites: [
          { name: "Docs", url: "https://a.dev" },
          "junk",
          { id: "b", label: "B", url: "https://b.dev", shortcut: 7 },
        ],
      })
      expect(websites).toHaveLength(2)
      expect(websites[0]).toMatchObject({ label: "Docs", url: "https://a.dev", shortcut: 1 })
      expect(websites[0].id).toMatch(/^[0-9a-f-]{36}$/)
      expect(websites[1]).toEqual({ id: "b", label: "B", url: "https://b.dev", shortcut: 7 })
    })

    it("gives duplicate website ids fresh unique ones", () => {
      const { websites } = parse({
        websites: [
          { id: "same", label: "A", url: "https://a.dev", shortcut: 1 },
          { id: "same", label: "B", url: "https://b.dev", shortcut: 2 },
        ],
      })
      expect(websites[0].id).toBe("same")
      expect(websites[1].id).not.toBe("same")
      expect(websites[1].id).toMatch(/^[0-9a-f-]{36}$/)
    })
  })

  describe("windowSizes", () => {
    it("reads legacy Percent keys and fills bad or missing values with defaults", () => {
      const { windowSizes } = parse({ windowSizes: { leftWidthPercent: 40, rightWidth: "wide", topHeight: 30 } })
      expect(windowSizes).toEqual({ leftWidth: 40, rightWidth: 60, topHeight: 30, bottomHeight: 60 })
    })
  })

  describe("scratchTabs", () => {
    it("renumbers duplicate and missing ids past the highest one", () => {
      const { scratchTabs } = parse({
        scratchTabs: [
          { id: "_1", content: "a" },
          { id: "_3", content: "b" },
          { id: "_1", content: "c" },
          { content: "d" },
        ],
      })
      expect(scratchTabs.map((t) => t.id)).toEqual(["_1", "_3", "_4", "_5"])
      expect(scratchTabs.map((t) => t.content)).toEqual(["a", "b", "c", "d"])
    })

    it("keeps tab names", () => {
      expect(parse({ scratchTabs: [{ id: "_1", name: "Todo", content: "" }] }).scratchTabs).toEqual([
        { id: "_1", name: "Todo", content: "" },
      ])
    })

    it("never lets lastTabNumber fall below a tab already issued", () => {
      expect(parse({ scratchTabs: [{ id: "_6", content: "" }], lastTabNumber: 2 }).lastTabNumber).toBe(6)
      expect(parse({ scratchTabs: [{ id: "_2", content: "" }], lastTabNumber: 9 }).lastTabNumber).toBe(9)
    })

    it("ignores tab ids whose suffix is not a safe integer", () => {
      const store = parse({
        scratchTabs: [
          { id: "_1.5", content: "a" },
          { id: "_Infinity", content: "b" },
          { id: "_2", content: "c" },
        ],
        lastTabNumber: 1,
      })
      expect(store.lastTabNumber).toBe(2)
      expect(StoreDataSchema.safeParse(store).success).toBe(true)
    })

    it("starts with one empty tab when none survive", () => {
      expect(parse({ scratchTabs: ["x"] }).scratchTabs).toEqual(DEFAULT_STORE.scratchTabs)
    })
  })

  describe("lists", () => {
    it("keeps a real target day and drops an impossible one", () => {
      const { lists } = parse({
        lists: [
          { id: "a", goal: "A", createdAt: 1, items: [], targetDate: "2024-02-29" },
          { id: "b", goal: "B", createdAt: 1, items: [], targetDate: "2023-02-29" },
        ],
      })
      expect(lists[0].targetDate).toBe("2024-02-29")
      expect(lists[1]).not.toHaveProperty("targetDate")
    })

    it("gives duplicate list and item ids fresh unique ones", () => {
      const { lists } = parse({
        lists: [
          { id: "x", goal: "", createdAt: 1, items: [{ id: "x", text: "", done: false }] },
          { id: "x", goal: "", createdAt: 1, items: [] },
        ],
      })
      const ids = [lists[0].id, lists[0].items[0].id, lists[1].id]
      expect(ids[0]).toBe("x")
      expect(new Set(ids).size).toBe(3)
    })

    it("repairs fields of a hand-edited list instead of discarding it", () => {
      const { lists } = parse({
        lists: [{ id: "a", goal: 3, completedAt: "soon", items: [{ id: "i", text: "do", done: "yes" }, null] }],
      })
      expect(lists).toEqual([{ id: "a", goal: "", createdAt: NOW, items: [{ id: "i", text: "do", done: false }] }])
    })
  })

  describe("searchUrl", () => {
    it.each(["ftp://x?q={query}", "https://x?q=", 42])("replaces %j with the default", (searchUrl) => {
      expect(parse({ searchUrl }).searchUrl).toBe(DEFAULT_STORE.searchUrl)
    })

    it("keeps a valid one", () => {
      expect(parse({ searchUrl: "https://kagi.com/search?q={query}" }).searchUrl).toBe(
        "https://kagi.com/search?q={query}",
      )
    })
  })
})

describe("StoreDataSchema, which checks what the renderer saves", () => {
  const fields = StoreDataSchema.shape

  it("rejects a list with an impossible target day", () => {
    const list = { id: "a", goal: "", createdAt: 1, items: [], targetDate: "2024-02-31" }
    expect(fields.lists.safeParse([list]).success).toBe(false)
  })

  it("rejects a site with no id", () => {
    expect(fields.websites.safeParse([{ label: "", url: "https://a.dev", shortcut: 1 }]).success).toBe(false)
  })

  it("rejects saving zero note tabs", () => {
    expect(fields.scratchTabs.safeParse([]).success).toBe(false)
  })
})
