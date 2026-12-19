import { useState, useEffect, useCallback, useRef } from "react"
import { PresetTabBar } from "@/components/preset-tab-bar"
import { BrowserView, type NavState } from "@/components/browser-view"
import { BrowserToolbar } from "@/components/browser-toolbar"
import { NotepadView, dedupeTabIds, maxTabNumber } from "@/components/notepad-view"
import { SettingsView } from "@/components/settings-view"
import { LeftSidebar, NAV_ITEMS } from "@/components/left-sidebar"
import { ViewSwitcher, stepSwitcher } from "@/components/view-switcher"
import { StashView } from "@/components/stash-view"
import { ListsView } from "@/components/lists-view"
import {
  DEFAULT_SEARCH_URL, fitTempPages, freeShortcuts, hostname, mostRecent, placeTempPage, tempCapacity, toTempUrl,
  type TempPage,
} from "@/lib/temp-tab"

export interface PresetSite {
  id: string
  label: string
  url: string
  shortcut: number | string
}

export type ViewMode = "browser" | "notepad" | "settings" | "stash" | "lists"

// Record the page's absolute base URL in stashed HTML so relative CSS/images resolve when
// rendered later. Replace any existing <base>, because a relative one would resolve against Qi.
function withBaseHref(html: string, url: string): string {
  if (!url) return html
  html = html.replace(/<base\b[^>]*>/gi, "")
  const tag = `<base href="${url.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">`
  const head = html.match(/<head[^>]*>/i)
  if (!head || head.index === undefined) return tag + html
  const at = head.index + head[0].length
  return html.slice(0, at) + tag + html.slice(at)
}

export default function App() {
  const [sites, setSites] = useState<PresetSite[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [view, setView] = useState<ViewMode>("settings")
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Notepad state (lifted for persistence)
  const [scratchTabs, setScratchTabs] = useState<{ id: string; name?: string; content: string }[]>([
    { id: "_1", content: "" },
  ])
  const [lastTabNumber, setLastTabNumber] = useState(1)
  const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [lists, setLists] = useState<QiList[]>([])
  const listsSaveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Temporary tabs: up to MAX_TEMP_TABS unsaved pages after the favorites
  const [tempPages, setTempPages] = useState<TempPage[]>([])
  const [composingTemp, setComposingTemp] = useState(false)
  const [searchUrl, setSearchUrl] = useState(DEFAULT_SEARCH_URL)
  // The favorite to return to when the last temporary tab closes
  const lastFavoriteId = useRef<string | null>(null)

  // Browser navigation state
  const webviewRefs = useRef<Record<string, WebviewElement | null>>({})
  const [navStates, setNavStates] = useState<Record<string, NavState>>({})

  const loadPersistedStore = useCallback(() => {
    setLoadError(null)
    window.electronAPI?.loadStore().then((data) => {
      if (data.websites?.length) {
        setSites(data.websites)
        setActiveId(data.websites[0].id)
      }
      if (data.scratchTabs?.length) {
        const tabs = dedupeTabIds(data.scratchTabs)
        setScratchTabs(tabs)
        setLastTabNumber(Math.max(data.lastTabNumber ?? 0, maxTabNumber(tabs)))
      }
      if (data.lists?.length) setLists(data.lists)
      if (data.searchUrl) setSearchUrl(data.searchUrl)
      setLoaded(true)
    }).catch((err) => {
      // Keep loaded false: autosave would otherwise write the empty default state over a
      // store that failed to load.
      console.error("Qi: could not load store", err)
      setLoadError(err instanceof Error ? err.message : String(err))
    })
  }, [])

  // Load persisted data on mount
  useEffect(() => {
    loadPersistedStore()
  }, [loadPersistedStore])

  // Auto-save scratch tabs (debounced)
  useEffect(() => {
    if (!loaded) return
    if (saveTimeout.current) clearTimeout(saveTimeout.current)
    saveTimeout.current = setTimeout(() => {
      window.electronAPI?.saveScratchTabs(scratchTabs, lastTabNumber)
    }, 500)
    return () => { if (saveTimeout.current) clearTimeout(saveTimeout.current) }
  }, [scratchTabs, lastTabNumber, loaded])

  // Auto-save lists (debounced). pendingLists holds an edit the timer hasn't written yet.
  const pendingLists = useRef<QiList[] | null>(null)
  useEffect(() => {
    if (!loaded) return
    pendingLists.current = lists
    if (listsSaveTimeout.current) clearTimeout(listsSaveTimeout.current)
    listsSaveTimeout.current = setTimeout(() => {
      pendingLists.current = null
      window.electronAPI?.saveLists(lists)
    }, 500)
    return () => { if (listsSaveTimeout.current) clearTimeout(listsSaveTimeout.current) }
  }, [lists, loaded])

  // Quitting tears the renderer down before the debounce fires, so write any pending edit now
  useEffect(() => {
    const flush = () => {
      if (!pendingLists.current) return
      window.electronAPI?.saveListsSync(pendingLists.current)
      pendingLists.current = null
    }
    window.addEventListener("beforeunload", flush)
    return () => window.removeEventListener("beforeunload", flush)
  }, [])

  // Each temporary tab takes the next free Cmd+digit, in slot order
  const tempCap = tempCapacity(sites)
  const shortcuts = freeShortcuts(sites)
  const tempTabs: PresetSite[] = tempPages.slice(0, tempCap).map((page, i) => ({
    id: page.id,
    url: page.url,
    label: hostname(navStates[page.id]?.url || page.url),
    shortcut: shortcuts[i],
  }))
  const tabs = [...sites, ...tempTabs]

  // A new favorite can take a slot a temporary tab was using
  useEffect(() => {
    setTempPages((prev) => fitTempPages(prev, tempCap))
    if (tempCap === 0) setComposingTemp(false)
  }, [tempCap])

  useEffect(() => {
    if (activeId && sites.some((s) => s.id === activeId)) lastFavoriteId.current = activeId
  }, [activeId, sites])

  // Persist websites when they change
  useEffect(() => {
    if (!loaded) return
    window.electronAPI?.saveWebsites(sites)
  }, [sites, loaded])

  // Prune stale refs and nav states for closed tabs
  const tempIds = tempPages.map((t) => t.id).join(" ")
  useEffect(() => {
    const siteIds = new Set(sites.map((s) => s.id))
    for (const id of tempIds.split(" ")) if (id) siteIds.add(id)
    for (const id of Object.keys(webviewRefs.current)) {
      if (!siteIds.has(id)) delete webviewRefs.current[id]
    }
    setNavStates((prev) => {
      const next: Record<string, NavState> = {}
      for (const id of Object.keys(prev)) {
        if (siteIds.has(id)) next[id] = prev[id]
      }
      return Object.keys(next).length === Object.keys(prev).length ? prev : next
    })
  }, [sites, tempIds])

  // Keyboard shortcuts: Cmd/Ctrl + digit
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        const num = parseInt(e.key, 10)
        if (!isNaN(num)) {
          const match = sites.find((s) => s.shortcut === num)
          if (match) {
            e.preventDefault()
            setActiveId(match.id)
            setView("browser")
          }
        }
      }
    },
    [sites]
  )

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [handleKeyDown])

  // Listen for Cmd+digit from main process (works even when webview has focus)
  useEffect(() => {
    return window.electronAPI?.onSwitchTab((shortcut) => {
      const match = tabs.find((s) => s.shortcut === shortcut)
      if (match) {
        setActiveId(match.id)
        setView("browser")
      }
    })
  }, [tabs])

  // View switcher (Alt+Tab). The main process sends the key actions, because key events from a
  // focused webview never reach this page. The handler reads refs so it subscribes once.
  const [switcherIndex, setSwitcherIndex] = useState<number | null>(null)
  const switcher = useRef({ open: null as number | null, navIndex: 0, lastNavIndex: 0 })

  // Tell the main process too, so it captures Enter and Escape only while the switcher shows
  const setSwitcher = useCallback((index: number | null) => {
    switcher.current.open = index
    setSwitcherIndex(index)
    window.electronAPI?.setSwitcherOpen(index !== null)
  }, [])

  // navIndex is -1 while a site is showing; lastNavIndex keeps the sidebar view used last
  useEffect(() => {
    const navIndex = NAV_ITEMS.findIndex((item) => item.view === view)
    switcher.current.navIndex = navIndex
    if (navIndex >= 0) switcher.current.lastNavIndex = navIndex
  }, [view])

  useEffect(() => {
    return window.electronAPI?.onSwitcher((action) => {
      const { open, navIndex, lastNavIndex } = switcher.current
      if (action === "next" || action === "prev") {
        setSwitcher(stepSwitcher(open, action === "next" ? 1 : -1, navIndex, lastNavIndex, NAV_ITEMS.length))
        return
      }
      if (action === "commit" && open !== null) setView(NAV_ITEMS[open].view)
      setSwitcher(null)
    })
  }, [setSwitcher])

  // A click that picks a view also closes the switcher. Left open, releasing Alt would
  // commit its highlighted view over the one just picked.
  const selectView = (picked: ViewMode) => {
    setView(picked)
    setSwitcher(null)
  }

  // Load a page into a temporary slot (see placeTempPage) and show it
  const openTemp = (url: string, replaceId?: string) => {
    if (tempCap === 0) return
    const page = { id: `temp-${crypto.randomUUID()}`, url, openedAt: Date.now() }
    setTempPages((prev) => placeTempPage(prev, page, tempCap, replaceId))
    setComposingTemp(false)
    setActiveId(page.id)
    selectView("browser")
  }

  const submitTemp = (text: string) => {
    const url = toTempUrl(text, searchUrl)
    if (url) openTemp(url)
    else setComposingTemp(false)
  }

  // A link that asks for a new window replaces the temporary tab showing, else the newest one
  const openLinkInTemp = (url: string) => {
    const showing = tempPages.find((t) => t.id === activeId)
    const target = showing ?? (tempPages.length ? mostRecent(tempPages) : undefined)
    openTemp(url, target?.id)
  }

  // Closing the tab that shows moves to its neighbor, or back to the favorite used last
  const closeTemp = (id: string) => {
    const at = tempPages.findIndex((t) => t.id === id)
    if (at < 0) return
    const rest = tempPages.filter((t) => t.id !== id)
    setTempPages(rest)
    if (activeId === id) {
      const neighbor = rest[Math.min(at, rest.length - 1)]
      setActiveId(neighbor?.id ?? lastFavoriteId.current ?? sites[0]?.id ?? null)
    }
  }

  // Cmd+T, Cmd+W, and new-window links arrive from the main process, because key events and
  // window requests from a focused webview never reach this page. The handler reads a ref so
  // it subscribes once.
  const tempCommands = useRef({ openLinkInTemp, closeTemp, view, activeId, tempPages, composingTemp, tempCap })
  tempCommands.current = { openLinkInTemp, closeTemp, view, activeId, tempPages, composingTemp, tempCap }
  useEffect(() => {
    return window.electronAPI?.onTempTab((command) => {
      const c = tempCommands.current
      if (command.action === "open") c.openLinkInTemp(command.url)
      else if (command.action === "new") { if (c.tempCap > 0) setComposingTemp(true) }
      else if (c.composingTemp) setComposingTemp(false)
      else if (c.view === "browser" && c.activeId && c.tempPages.some((t) => t.id === c.activeId)) c.closeTemp(c.activeId)
    })
  }, [])

  const handleSearchUrlChange = async (next: string) => {
    await window.electronAPI?.saveSearchUrl(next)
    setSearchUrl(next)
  }

  const handleSelectSite = (site: PresetSite) => {
    setActiveId(site.id)
    selectView("browser")
  }

  const handleRenameSite = (id: string, label: string) => {
    setSites((prev) => prev.map((s) => (s.id === id ? { ...s, label } : s)))
  }

  // Webview ref and nav state callbacks (stable refs to avoid re-renders)
  const handleWebviewRef = useCallback((siteId: string, el: WebviewElement | null) => {
    webviewRefs.current[siteId] = el
  }, [])

  const handleNavStateChange = useCallback((siteId: string, state: NavState) => {
    setNavStates((prev) => ({ ...prev, [siteId]: state }))
  }, [])

  // Toolbar actions
  const activeSite = tabs.find((s) => s.id === activeId) ?? null
  const activeNav = (activeId && navStates[activeId]) || { canGoBack: false, canGoForward: false, url: "" }

  const handleBack = useCallback(() => {
    if (activeId) webviewRefs.current[activeId]?.goBack()
  }, [activeId])

  const handleForward = useCallback(() => {
    if (activeId) webviewRefs.current[activeId]?.goForward()
  }, [activeId])

  const handleHome = useCallback(() => {
    if (activeId && activeSite) webviewRefs.current[activeId]?.loadURL(activeSite.url)
  }, [activeId, activeSite])

  const handleReload = useCallback(() => {
    if (activeId) webviewRefs.current[activeId]?.reload()
  }, [activeId])

  // Save the active page's raw HTML to the stash as a .txt file
  const handleStashPage = useCallback(async () => {
    const wv = activeId ? webviewRefs.current[activeId] : null
    if (!wv) return false
    try {
      const api = window.electronAPI
      if (!api) throw new Error("Stash unavailable")
      // baseURI is already absolute and accounts for any <base> the page sets
      const { html, baseURI } = await wv.executeJavaScript<{ html: string; baseURI: string }>(
        "({ html: document.documentElement.outerHTML, baseURI: document.baseURI })"
      )
      const title = wv.getTitle() || activeSite?.label || "page"
      await api.saveStash(title, withBaseHref(html, baseURI))
      return true
    } catch {
      return false
    }
  }, [activeId, activeSite])

  if (loadError) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background text-foreground font-sans">
        <div className="max-w-md px-6 text-center">
          <p className="text-sm font-medium">Could not load saved data.</p>
          <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
          <button
            type="button"
            className="mt-4 rounded-md border border-border px-3 py-1.5 text-sm"
            onClick={loadPersistedStore}
          >
            Retry
          </button>
        </div>
      </div>
    )
  }

  if (!loaded) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background text-foreground font-sans text-sm text-muted-foreground">
        Loading…
      </div>
    )
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground font-sans">
      <LeftSidebar activeView={view} onSelect={selectView} />

      {switcherIndex !== null && (
        <ViewSwitcher index={switcherIndex} onPick={selectView} />
      )}

      <div className="flex flex-col flex-1 min-w-0">
        <PresetTabBar
          sites={sites}
          temps={tempTabs}
          activeId={view === "browser" ? activeId : null}
          onSelect={handleSelectSite}
          onRename={handleRenameSite}
          canAddTemp={tempCap > 0}
          tempsFull={tempTabs.length >= tempCap}
          composingTemp={composingTemp}
          onComposeTemp={() => setComposingTemp(true)}
          onSubmitTemp={submitTemp}
          onCancelTemp={() => setComposingTemp(false)}
          onCloseTemp={closeTemp}
        />

        <main className="flex flex-col flex-1 min-h-0">
          {view === "settings" && (
            <SettingsView
              sites={sites}
              onSitesChange={setSites}
              searchUrl={searchUrl}
              onSearchUrlChange={handleSearchUrlChange}
            />
          )}
          {view === "notepad" && (
            <NotepadView
              tabs={scratchTabs}
              onTabsChange={setScratchTabs}
              lastTabNumber={lastTabNumber}
              onLastTabNumberChange={setLastTabNumber}
            />
          )}
          {view === "stash" && <StashView />}
          {view === "lists" && <ListsView lists={lists} onListsChange={setLists} />}

          {/* Toolbar, only visible in browser mode */}
          {view === "browser" && (
            <BrowserToolbar
              canGoBack={activeNav.canGoBack}
              canGoForward={activeNav.canGoForward}
              url={activeNav.url}
              onBack={handleBack}
              onForward={handleForward}
              onHome={handleHome}
              onReload={handleReload}
              onStashPage={handleStashPage}
            />
          )}

          {/* Browser pane, always mounted to preserve webview state */}
          <div
            className="flex-1 relative min-h-0"
            style={{ display: view === "browser" ? "flex" : "none" }}
          >
            {tabs.map((site) => (
              <BrowserView
                key={site.id}
                site={site}
                visible={view === "browser" && activeId === site.id}
                onWebviewRef={handleWebviewRef}
                onNavStateChange={handleNavStateChange}
              />
            ))}
            {!activeSite && (
              <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
                Select a site from the tab bar or add one in Settings.
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
