import { useState, useRef } from "react"
import { Plus, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { hostname } from "@/lib/temp-tab"
import type { PresetSite } from "@/shared/schema"

interface PresetTabBarProps {
  sites: PresetSite[]
  temps: PresetSite[]
  activeId: string | null
  onSelect: (site: PresetSite) => void
  onRename: (id: string, label: string) => void
  canAddTemp: boolean
  // All temporary slots are used, so a new page replaces the least recently opened one
  tempsFull: boolean
  composingTemp: boolean
  onComposeTemp: () => void
  onSubmitTemp: (text: string) => void
  onCancelTemp: () => void
  onCloseTemp: (id: string) => void
}

function ShortcutBadge({ shortcut, isActive }: { shortcut: number | string; isActive: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[9px] font-mono leading-none border",
        "transition-colors duration-150",
        isActive
          ? "border-border bg-muted text-muted-foreground"
          : "border-border/40 bg-muted/30 text-muted-foreground/40 group-hover:border-border/60 group-hover:text-muted-foreground/60",
      )}
    >
      <span className="text-[10px] leading-none">{"⌘"}</span>
      <span>{shortcut}</span>
    </span>
  )
}

// The input that opens the temporary tab: a URL or a search query
function TempTabInput({ onSubmit, onCancel }: { onSubmit: (text: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState("")
  return (
    <div className="flex items-center px-2 w-[220px] shrink-0 border-r border-dashed border-border">
      <input
        autoFocus
        value={draft}
        placeholder="URL or search"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onSubmit(draft)
          else if (e.key === "Escape") onCancel()
        }}
        onBlur={onCancel}
        spellCheck={false}
        aria-label="Open a temporary tab"
        className="w-full text-xs bg-background text-foreground px-2 py-1 rounded-sm outline-none border border-border placeholder:text-muted-foreground/50"
      />
    </div>
  )
}

export function PresetTabBar({
  sites,
  temps,
  activeId,
  onSelect,
  onRename,
  canAddTemp,
  tempsFull,
  composingTemp,
  onComposeTemp,
  onSubmitTemp,
  onCancelTemp,
  onCloseTemp,
}: PresetTabBarProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftLabel, setDraftLabel] = useState("")
  // Set on Escape so the blur fired as the input unmounts doesn't commit the discarded draft
  const skipBlurCommit = useRef(false)

  const startRename = (site: PresetSite) => {
    setEditingId(site.id)
    setDraftLabel(site.label)
  }

  // Names are optional, so an empty draft is a valid (unnamed) label
  const commitRename = () => {
    if (editingId === null) return
    onRename(editingId, draftLabel.trim())
    setEditingId(null)
  }

  return (
    <div className="flex items-stretch h-11 bg-tab-bar border-b border-border overflow-x-auto shrink-0 select-none">
      {sites.map((site) => {
        const isActive = activeId === site.id
        const isEditing = editingId === site.id
        return (
          // A div rather than a button so the rename input can live inside it
          <div
            key={site.id}
            role="button"
            tabIndex={0}
            onClick={() => onSelect(site)}
            onDoubleClick={() => startRename(site)}
            onKeyDown={(e) => {
              if (isEditing) return
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onSelect(site)
              } else if (e.key === "F2") {
                e.preventDefault()
                startRename(site)
              }
            }}
            title="Double-click or press F2 to rename"
            aria-label={site.label || hostname(site.url)}
            className={cn(
              "relative flex flex-col items-center justify-center px-4 min-w-[80px] max-w-[120px] shrink-0 cursor-pointer transition-colors duration-150 group",
              "border-r border-border",
              isActive
                ? "bg-background text-foreground"
                : "text-muted-foreground hover:bg-tab-hover hover:text-foreground",
            )}
          >
            {isActive && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-tab-active rounded-t-full" />}
            {isEditing ? (
              <input
                autoFocus
                value={draftLabel}
                maxLength={40}
                placeholder="Name"
                onChange={(e) => setDraftLabel(e.target.value)}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename()
                  else if (e.key === "Escape") {
                    // Blur before unmounting: removal alone doesn't reliably fire blur, which would leave the flag set
                    skipBlurCommit.current = true
                    e.currentTarget.blur()
                    setEditingId(null)
                  }
                }}
                onBlur={() => {
                  if (skipBlurCommit.current) {
                    skipBlurCommit.current = false
                    return
                  }
                  commitRename()
                }}
                spellCheck={false}
                aria-label={`Rename tab ${site.label || hostname(site.url)}`}
                className="w-full text-xs font-medium text-center leading-none mb-1.5 bg-background text-foreground px-1 py-0.5 rounded-sm outline-none border border-border placeholder:text-muted-foreground/40"
              />
            ) : (
              site.label && (
                <span className="text-xs font-medium truncate whitespace-pre w-full text-center leading-none mb-1.5">
                  {site.label}
                </span>
              )
            )}
            <ShortcutBadge shortcut={site.shortcut} isActive={isActive} />
          </div>
        )
      })}

      {temps.map((temp) => {
        const isActive = activeId === temp.id
        return (
          <div
            key={temp.id}
            role="button"
            tabIndex={0}
            onClick={() => onSelect(temp)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onSelect(temp)
              }
            }}
            title={`Temporary tab: ${temp.url}`}
            aria-label={`Temporary tab ${temp.label}`}
            className={cn(
              "relative flex flex-col items-center justify-center px-4 min-w-[80px] max-w-[140px] shrink-0 cursor-pointer transition-colors duration-150 group",
              "border-r border-dashed border-border",
              isActive
                ? "bg-background text-foreground"
                : "text-muted-foreground hover:bg-tab-hover hover:text-foreground",
            )}
          >
            {isActive && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-tab-active/50 rounded-t-full" />}
            <span className="text-xs italic truncate whitespace-pre w-full text-center leading-none mb-1.5">
              {temp.label}
            </span>
            <ShortcutBadge shortcut={temp.shortcut} isActive={isActive} />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onCloseTemp(temp.id)
              }}
              title="Close temporary tab (⌘W)"
              aria-label={`Close temporary tab ${temp.label}`}
              className="absolute top-1 right-1 flex items-center justify-center w-4 h-4 rounded-sm opacity-0 group-hover:opacity-100 focus:opacity-100 text-muted-foreground hover:text-foreground hover:bg-muted transition-opacity"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )
      })}

      {composingTemp && <TempTabInput onSubmit={onSubmitTemp} onCancel={onCancelTemp} />}

      {canAddTemp && !composingTemp && (
        <button
          type="button"
          onClick={onComposeTemp}
          title={tempsFull ? "Replace the oldest temporary tab (⌘T)" : "New temporary tab (⌘T)"}
          aria-label={tempsFull ? "Replace the oldest temporary tab" : "New temporary tab"}
          className="flex items-center justify-center w-10 shrink-0 text-muted-foreground/60 hover:text-foreground hover:bg-tab-hover transition-colors duration-150"
        >
          <Plus className="w-4 h-4" />
        </button>
      )}
    </div>
  )
}
