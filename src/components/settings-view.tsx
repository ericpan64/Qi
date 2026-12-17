import { useState } from "react"
import { cn } from "@/lib/utils"
import { SearchUrlSchema } from "@/shared/schema"

interface SettingsViewProps {
  searchUrl: string
  onSearchUrlChange: (searchUrl: string) => Promise<void>
}

// Where the temporary tab sends a query that isn't a URL
function SearchUrlSetting({ searchUrl, onChange }: { searchUrl: string; onChange: (next: string) => Promise<void> }) {
  const [draft, setDraft] = useState(searchUrl)
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle")
  const valid = SearchUrlSchema.safeParse(draft.trim()).success

  const save = async () => {
    try {
      await onChange(draft.trim())
      setStatus("saved")
    } catch {
      setStatus("error")
    }
  }

  return (
    <div className="border-t border-border pt-8 mb-8">
      <h2 className="text-sm font-semibold text-foreground mb-1">Temporary tab search</h2>
      <p className="text-xs text-muted-foreground mb-5">
        Text typed into a new temporary tab (⌘T) that isn't a URL is searched here. Put{" "}
        <code className="font-mono">{"{query}"}</code> where the search terms go.
      </p>
      <div className="flex items-center gap-2 max-w-xl">
        <input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setStatus("idle")
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && valid) save()
          }}
          spellCheck={false}
          aria-label="Search URL"
          className="flex-1 bg-input border border-border rounded-lg px-3 py-2 text-sm text-foreground font-mono outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
        />
        <button
          type="button"
          onClick={save}
          disabled={!valid || draft.trim() === searchUrl}
          className="px-4 py-2 bg-secondary text-secondary-foreground rounded-lg text-sm font-medium hover:bg-tab-hover transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Save
        </button>
      </div>
      <p className={cn("text-xs mt-2", valid && status !== "error" ? "text-muted-foreground" : "text-destructive")}>
        {!valid
          ? "Must start with http:// or https:// and contain {query}"
          : status === "error"
            ? "Couldn't save the search URL"
            : status === "saved"
              ? "Saved"
              : "\u00a0"}
      </p>
    </div>
  )
}

export function SettingsView({ searchUrl, onSearchUrlChange }: SettingsViewProps) {
  const [windowSize, setWindowSize] = useState({
    leftWidth: 60,
    rightWidth: 60,
    topHeight: 60,
    bottomHeight: 60,
  })

  const handleSaveSizes = () => {
    window.electronAPI?.saveWindowSizes(windowSize)
  }

  return (
    <div className="flex-1 overflow-y-auto bg-background">
      <div className="max-w-4xl mx-auto px-6 py-8">
        <h1 className="text-xl font-semibold text-foreground tracking-tight mb-8">Settings</h1>

        {/* Keyed so the draft resets once the saved value loads from the store */}
        <SearchUrlSetting key={searchUrl} searchUrl={searchUrl} onChange={onSearchUrlChange} />

        <div className="border-t border-border pt-8">
          <h2 className="text-sm font-semibold text-foreground mb-1">Window size</h2>
          <p className="text-xs text-muted-foreground mb-5">Configure default positioning percentages</p>
          <div className="grid grid-cols-2 gap-4 max-w-sm">
            {(["leftWidth", "rightWidth", "topHeight", "bottomHeight"] as const).map((key) => (
              <div key={key} className="flex flex-col gap-1.5">
                <label htmlFor={`window-${key}`} className="text-xs font-medium text-muted-foreground capitalize">
                  {key.replace(/([A-Z])/g, " $1").trim()} %
                </label>
                <input
                  id={`window-${key}`}
                  type="number"
                  min={10}
                  max={100}
                  value={windowSize[key]}
                  onChange={(e) => setWindowSize((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                  className="w-full bg-input border border-border rounded-lg px-3 py-2 text-sm text-foreground font-mono outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
                />
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={handleSaveSizes}
            className="mt-4 px-4 py-2 bg-secondary text-secondary-foreground rounded-lg text-sm font-medium hover:bg-tab-hover transition-colors"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  )
}
