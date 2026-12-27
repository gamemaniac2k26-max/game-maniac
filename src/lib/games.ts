/**
 * Games per entry. An entry can have several games. When staff use "Switch game"
 * on a running entry, each game gets start/end times and play time is split exactly;
 * games picked in the form without times share the remaining time equally.
 */
import type { GamePlay, Session } from '../types'
import { getSessionBounds } from './time'

/** Key used to spot the same game written differently ("Split-Fiction" = "split fiction"). */
export function gameKey(name: string): string {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
}

/** Tidy and de-duplicate game names, keeping the first spelling of each. */
export function dedupeGames(names: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of names) {
    const name = String(raw || '').replace(/\s+/g, ' ').trim()
    const key = gameKey(name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

/** Games of an entry; falls back to the older comma-separated `game` text. */
export function gamesOf(s: Pick<Session, 'games' | 'game'>): GamePlay[] {
  if (s.games && s.games.length) return s.games
  return splitGameNames(s.game).map((name) => ({ name }))
}

export function splitGameNames(text: string | undefined | null): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of String(text || '').split(/[,/|]+/)) {
    const name = raw.trim()
    if (!name) continue
    const key = gameKey(name)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

export function gameNames(s: Pick<Session, 'games' | 'game'>): string[] {
  const seen = new Set<string>()
  return gamesOf(s)
    .map((g) => g.name)
    .filter((n) => {
      const k = gameKey(n)
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
}

/** Play minutes of an entry (end, or "now" for running entries), minus pauses. */
export function playMinutes(s: Session, now: number = Date.now()): number {
  const b = getSessionBounds(s)
  if (!b) return 0
  const end = b.end ? b.end.getTime() : Math.max(b.start.getTime(), Math.min(now, s.updatedAt || now))
  const ms = end - b.start.getTime() - (s.pausedMs || 0)
  return Math.max(0, Math.round(ms / 60000))
}

/** Minutes per game name for one entry. */
export function minutesByGame(s: Session, now: number = Date.now()): Map<string, number> {
  const out = new Map<string, number>()
  const list = gamesOf(s)
  const total = playMinutes(s, now)
  if (!list.length || total <= 0) return out
  const b = getSessionBounds(s)
  const start = b ? b.start.getTime() : 0
  const end = b?.end ? b.end.getTime() : now

  let timedTotal = 0
  const untimed: string[] = []
  for (const g of list) {
    if (g.startedAt) {
      const from = Math.max(start, g.startedAt)
      const to = Math.min(end, g.endedAt || end)
      const m = Math.max(0, Math.round((to - from) / 60000))
      timedTotal += m
      out.set(g.name, (out.get(g.name) || 0) + m)
    } else {
      untimed.push(g.name)
    }
  }
  if (untimed.length) {
    const left = Math.max(0, total - timedTotal)
    const each = left / untimed.length
    for (const name of untimed) out.set(name, (out.get(name) || 0) + each)
  } else if (timedTotal > 0 && timedTotal !== total) {
    // Scale timed segments to the billed play time (pauses, edited end time)
    for (const [name, m] of out) out.set(name, (m / timedTotal) * total)
  }
  return out
}

/** The game currently being played on a running entry (last open segment). */
export function currentGame(s: Session): string | null {
  const list = gamesOf(s)
  if (!list.length) return null
  const open = [...list].reverse().find((g) => g.startedAt && !g.endedAt)
  return (open || list[list.length - 1]).name
}

/** Start a new game on a running entry: closes the open one and records the switch time. */
export function switchGame(s: Session, name: string, now: number = Date.now()): Pick<Session, 'games' | 'game'> {
  const b = getSessionBounds(s)
  const start = b ? b.start.getTime() : now
  let list = gamesOf(s).map((g) => ({ ...g }))
  if (list.length && list.every((g) => !g.startedAt)) {
    // Games picked in the form had no times: the last one is what was being played until now
    const last = list[list.length - 1]
    list = [...list.slice(0, -1), { ...last, startedAt: start }]
  }
  list = list.map((g) => (g.startedAt && !g.endedAt ? { ...g, endedAt: now } : g))
  list.push({ name, startedAt: now, endedAt: null })
  const names = Array.from(new Set(list.map((g) => g.name)))
  return { games: list, game: names.join(', ') }
}

/** Apply a picked set of game names from the form, keeping any recorded switch times. */
export function withPickedGames(s: Pick<Session, 'games' | 'game'> | null | undefined, names: string[]): Pick<Session, 'games' | 'game'> {
  const wanted = names.map((n) => n.trim()).filter(Boolean)
  const existing = s ? gamesOf(s) : []
  const keep = existing.filter((g) => wanted.some((n) => gameKey(n) === gameKey(g.name)))
  for (const n of wanted) {
    if (!keep.some((g) => gameKey(g.name) === gameKey(n))) keep.push({ name: n })
  }
  return { games: keep.length ? keep : undefined, game: wanted.join(', ') }
}
