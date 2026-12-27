import { useEffect, useMemo, useState } from 'react'
import {
  applyDrinkStockChanges,
  formatFirebaseError,
  removeSession,
  saveSession,
  subscribeSessions,
} from '../lib/storage'
import { uid } from '../lib/defaults'
import { todayKey } from '../lib/businessDay'
import { switchGame as switchGameOn } from '../lib/games'
import { applyPayment, billForSessions } from '../lib/payments'
import { useAuthUser } from '../lib/role'
import { addMinutesToTime, nowTimeValue } from '../lib/time'
import type { SaleLine, Session, SessionInput, StationLine } from '../types'
import { buildGroups, normalizeSessionType, saleLinesTotal, sessionTotal } from '../types'

function normalizeSession(session: Session): Session {
  const drinkLines = session.drinkLines || []
  const foodLines = session.foodLines || []
  const lineDrinks = saleLinesTotal(drinkLines)
  const lineFood = saleLinesTotal(foodLines)
  // After End, dialog totals win; otherwise prefer line items when present
  const drinks = session.released
    ? session.drinks || 0
    : lineDrinks || session.drinks || 0
  const food = session.released ? session.food || 0 : lineFood || session.food || 0
  return {
    ...session,
    type: normalizeSessionType(session.type),
    friends: session.friends || '',
    groupId: session.groupId || null,
    released: Boolean(session.released),
    pausedAt: session.pausedAt || null,
    pausedMs: session.pausedMs || 0,
    chips: session.chips || 0,
    drinkLines,
    foodLines,
    drinks,
    food,
  }
}

export function useSessions(date: string, refreshToken = 0) {
  const authUser = useAuthUser()
  const [sessions, setSessions] = useState<Session[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    setError(null)
    const unsub = subscribeSessions(
      date,
      (data) => {
        setSessions(data.map(normalizeSession))
        setLoading(false)
      },
      (err) => {
        setError(formatFirebaseError(err))
        setLoading(false)
      },
    )
    return unsub
  }, [date, refreshToken])

  const groups = useMemo(() => buildGroups(sessions), [sessions])

  const summary = useMemo(() => {
    const total = sessions.reduce((sum, s) => sum + sessionTotal(s), 0)
    const cash = sessions
      .filter((s) => s.status === 'Paid')
      .reduce((sum, s) => {
        if (s.cashPaid != null || s.upiPaid != null) return sum + (s.cashPaid || 0)
        return s.paymentMode === 'Cash' ? sum + sessionTotal(s) : sum
      }, 0)
    const upi = sessions
      .filter((s) => s.status === 'Paid')
      .reduce((sum, s) => {
        if (s.cashPaid != null || s.upiPaid != null) return sum + (s.upiPaid || 0)
        return s.paymentMode === 'UPI' ? sum + sessionTotal(s) : sum
      }, 0)
    const pending = sessions
      .filter((s) => s.status === 'Pending')
      .reduce((sum, s) => sum + (s.pending || sessionTotal(s)), 0)
    const credit = sessions
      .filter((s) => s.status === 'Credit')
      .reduce((sum, s) => sum + (s.credit || sessionTotal(s)), 0)
    return { count: sessions.length, total, cash, upi, pending, credit, groups: groups.length }
  }, [sessions, groups.length])

  async function upsert(input: SessionInput, id?: string) {
    const now = Date.now()
    const existing = id ? sessions.find((s) => s.id === id) : undefined
    const drinkLines: SaleLine[] = input.drinkLines || []
    const foodLines: SaleLine[] = input.foodLines || []
    const session: Session = {
      ...input,
      // Editing an entry never drops its payment history or game timeline
      payments: input.payments ?? existing?.payments,
      phone: input.phone !== undefined ? input.phone || undefined : existing?.phone,
      games: input.games !== undefined ? input.games : existing?.games,
      friends: input.friends || '',
      groupId: input.groupId || null,
      released: input.released ?? existing?.released ?? false,
      drinkLines,
      foodLines,
      id: id || uid(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await applyDrinkStockChanges(existing?.drinkLines, drinkLines)
    await saveSession(session)
    return session
  }

  async function saveGroup(payload: {
    groupId: string
    shared: Omit<SessionInput, 'console' | 'startTime' | 'endTime' | 'price' | 'game'>
    stations: StationLine[]
    existingIds: string[]
  }) {
    const now = Date.now()
    const keptIds = new Set(payload.stations.map((s) => s.id))
    const previousPrimary = payload.existingIds
      .map((id) => sessions.find((s) => s.id === id))
      .find((s) => s && ((s.drinkLines && s.drinkLines.length) || (s.drinks || 0) > 0 || (s.food || 0) > 0))
      || (payload.existingIds[0] ? sessions.find((s) => s.id === payload.existingIds[0]) : undefined)

    // Remove stations deleted from the group
    for (const oldId of payload.existingIds) {
      if (!keptIds.has(oldId)) {
        await removeSession(oldId)
      }
    }

    const groupPayments = payload.existingIds
      .map((id) => sessions.find((s) => s.id === id))
      .find((s) => s?.payments)?.payments
    const nextDrinkLines = payload.shared.drinkLines || []
    await applyDrinkStockChanges(previousPrimary?.drinkLines, nextDrinkLines)

    for (let i = 0; i < payload.stations.length; i += 1) {
      const station = payload.stations[i]
      const isExisting = payload.existingIds.includes(station.id)
      const existing = isExisting ? sessions.find((s) => s.id === station.id) : undefined
      const isPrimary = i === 0
      const session: Session = {
        ...payload.shared,
        console: station.console,
        startTime: station.startTime,
        endTime: station.endTime,
        price: station.price || 0,
        game: station.game || '',
        games: undefined,
        payments: isPrimary ? groupPayments : undefined,
        // Keep extras on first station only so group total doesn't multiply
        drinks: isPrimary ? payload.shared.drinks || 0 : 0,
        chips: isPrimary ? payload.shared.chips || 0 : 0,
        food: isPrimary ? payload.shared.food || 0 : 0,
        drinkLines: isPrimary ? nextDrinkLines : [],
        foodLines: isPrimary ? payload.shared.foodLines || [] : [],
        pending: isPrimary ? payload.shared.pending || 0 : 0,
        credit: isPrimary ? payload.shared.credit || 0 : 0,
        alreadyPaid: isPrimary ? payload.shared.alreadyPaid || 0 : 0,
        cashPaid: isPrimary ? payload.shared.cashPaid : undefined,
        upiPaid: isPrimary ? payload.shared.upiPaid : undefined,
        released: existing?.released ?? false,
        id: isExisting ? station.id : uid(),
        createdAt: existing?.createdAt ?? now + i,
        updatedAt: now,
      }
      await saveSession(session)
    }
  }

  async function remove(id: string) {
    const existing = sessions.find((s) => s.id === id)
    if (existing?.drinkLines?.length) {
      await applyDrinkStockChanges(existing.drinkLines, [])
    }
    await removeSession(id)
  }

  async function removeGroup(groupId: string) {
    const members = sessions.filter((s) => s.groupId === groupId)
    const withDrinks = members.find((s) => (s.drinkLines || []).length > 0)
    if (withDrinks) {
      await applyDrinkStockChanges(withDrinks.drinkLines, [])
    }
    for (const member of members) {
      await removeSession(member.id)
    }
  }

  /** End session now so the system becomes free. Dialog amounts always override. */
  async function endSession(
    id: string,
    opts?: {
      endTime?: string
      price?: number
      drinks?: number
      food?: number
      chips?: number
    },
  ) {
    const existing = sessions.find((s) => s.id === id)
    if (!existing) return
    let end = opts?.endTime || nowTimeValue()
    // If somehow same minute as start, nudge 1 minute so overnight logic never triggers
    if (end === existing.startTime) {
      const [h, m] = end.split(':').map(Number)
      const total = (h * 60 + m + 1) % (24 * 60)
      end = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
    }
    const nextPrice = opts && 'price' in opts ? Number(opts.price) || 0 : existing.price
    const nextDrinks =
      opts && 'drinks' in opts
        ? Number(opts.drinks) || 0
        : saleLinesTotal(existing.drinkLines) || existing.drinks || 0
    const nextFood =
      opts && 'food' in opts
        ? Number(opts.food) || 0
        : saleLinesTotal(existing.foodLines) || existing.food || 0
    const nextChips =
      opts && 'chips' in opts ? Number(opts.chips) || 0 : existing.chips || 0
    const bill = sessionTotal({
      price: nextPrice,
      drinks: nextDrinks,
      chips: nextChips,
      food: nextFood,
    })
    // Fold any open pause into pausedMs before ending
    let pausedMs = existing.pausedMs || 0
    if (existing.pausedAt) {
      pausedMs += Math.max(0, Date.now() - existing.pausedAt)
    }
    const ended: Session = {
      ...existing,
      endTime: end,
      price: nextPrice,
      drinks: nextDrinks,
      food: nextFood,
      chips: nextChips,
      // Keep line items for history; billing totals use drinks/food fields after release
      released: true,
      pausedAt: null,
      pausedMs,
      pending: existing.status === 'Pending' ? bill : existing.pending,
      credit: existing.status === 'Credit' ? bill : existing.credit,
      updatedAt: Date.now(),
    }
    await saveSession(ended)
    return ended
  }

  async function pauseSession(id: string) {
    const existing = sessions.find((s) => s.id === id)
    if (!existing || existing.released || existing.pausedAt) return
    await saveSession({
      ...existing,
      pausedAt: Date.now(),
      pausedMs: existing.pausedMs || 0,
      updatedAt: Date.now(),
    })
  }

  async function resumeSession(id: string) {
    const existing = sessions.find((s) => s.id === id)
    if (!existing?.pausedAt) return
    const pauseDuration = Math.max(0, Date.now() - existing.pausedAt)
    const pausedMs = (existing.pausedMs || 0) + pauseDuration
    // Extend fixed end so remaining time is preserved after the break
    let endTime = existing.endTime
    if (endTime) {
      const minutes = Math.max(1, Math.ceil(pauseDuration / 60000))
      endTime = addMinutesToTime(endTime, minutes)
    }
    await saveSession({
      ...existing,
      endTime,
      pausedAt: null,
      pausedMs,
      updatedAt: Date.now(),
    })
  }

  /** Record a (part) payment on a solo entry. Remaining stays Pending/Credit. */
  async function markPaid(
    id: string,
    payload: { cash: number; upi: number; leaveAs: 'Pending' | 'Credit' },
  ) {
    const existing = sessions.find((s) => s.id === id)
    if (!existing) return
    const updated = applyPayment(billForSessions([existing]), {
      ...payload,
      date: todayKey(),
      by: authUser?.displayName || '',
    })
    for (const s of updated) await saveSession(s)
    return updated[0]
  }

  /** Record a (part) payment on a whole group (stored on its first system). */
  async function markGroupPaid(
    groupId: string,
    payload: { cash: number; upi: number; leaveAs: 'Pending' | 'Credit' },
  ) {
    const members = sessions.filter((s) => s.groupId === groupId)
    if (!members.length) return
    const updated = applyPayment(billForSessions(members), {
      ...payload,
      date: todayKey(),
      by: authUser?.displayName || '',
    })
    for (const s of updated) await saveSession(s)
  }

  /** Running entry: customer switched game now. */
  async function switchGame(id: string, name: string) {
    const existing = sessions.find((s) => s.id === id)
    if (!existing || !name.trim()) return
    await saveSession({ ...existing, ...switchGameOn(existing, name.trim()), updatedAt: Date.now() })
  }

  return {
    sessions,
    groups,
    loading,
    error,
    summary,
    upsert,
    saveGroup,
    remove,
    removeGroup,
    endSession,
    pauseSession,
    resumeSession,
    markPaid,
    markGroupPaid,
    switchGame,
  }
}
