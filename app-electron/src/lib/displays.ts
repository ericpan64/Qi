// Pure geometry for moving a window between displays. No Electron import, so it can be tested
// without starting the app.

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

// bounds is the whole screen and decides which displays are neighbors. workArea leaves out the
// menu bar and dock, and is where the window goes.
export interface DisplayArea {
  id: number
  bounds: Rect
  workArea: Rect
}

export type Direction = "left" | "right" | "up" | "down"

// How far past the current screen's edge a display starts, or a negative number when it does
// not lie entirely beyond that edge
function gapBeyond(from: Rect, to: Rect, direction: Direction): number {
  switch (direction) {
    case "left": return from.x - (to.x + to.width)
    case "right": return to.x - (from.x + from.width)
    case "up": return from.y - (to.y + to.height)
    case "down": return to.y - (from.y + from.height)
  }
}

// The display beyond the current screen's edge in the given direction, or null when there is
// none. With several, the closest one that lines up best along that edge wins.
export function pickDisplay<D extends DisplayArea>(current: D, all: D[], direction: Direction): D | null {
  const from = current.bounds
  const horizontal = direction === "left" || direction === "right"
  const mid = (r: Rect) => (horizontal ? r.y + r.height / 2 : r.x + r.width / 2)
  let best: D | null = null
  let bestScore = Infinity
  for (const d of all) {
    if (d.id === current.id) continue
    const gap = gapBeyond(from, d.bounds, direction)
    if (gap < 0) continue
    const score = gap + Math.abs(mid(d.bounds) - mid(from))
    if (score < bestScore) {
      best = d
      bestScore = score
    }
  }
  return best
}

// Place the window on the target work area at the same relative position and size it had on
// the source work area, kept inside the target.
export function mapBounds(bounds: Rect, from: Rect, to: Rect): Rect {
  const width = Math.min(to.width, Math.round((bounds.width / from.width) * to.width))
  const height = Math.min(to.height, Math.round((bounds.height / from.height) * to.height))
  const x = to.x + Math.round(((bounds.x - from.x) / from.width) * to.width)
  const y = to.y + Math.round(((bounds.y - from.y) / from.height) * to.height)
  return {
    x: Math.min(Math.max(x, to.x), to.x + to.width - width),
    y: Math.min(Math.max(y, to.y), to.y + to.height - height),
    width,
    height,
  }
}
