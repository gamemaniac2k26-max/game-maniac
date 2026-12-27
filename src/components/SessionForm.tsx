import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { emptySession } from '../lib/defaults'
import { findConflicts, partitionConflicts, type TimeBlock } from '../lib/conflicts'
import { useCustomers } from '../hooks/useCustomers'
import { useInventory } from '../hooks/useInventory'
import { addMinutesToTime, nowTimeValue } from '../lib/time'
import type {
  AppSettings,
  Booking,
  Session,
  SessionInput,
  SessionStatus,
  SessionType,
  PaymentMode,
} from '../types'
import { normalizeSessionType, saleLinesTotal, sessionTypeLabel } from '../types'
import { ConflictDialog } from './ConflictDialog'
import { CustomerNameInput } from './CustomerNameInput'
import { SaleLinesPicker } from './SaleLinesPicker'
import { Time12Input } from './Time12Input'
import { GamePicker } from './GamePicker'
import { splitGameNames, withPickedGames } from '../lib/games'
import { cleanPhone, isValidPhone } from '../lib/phone'

const DURATION_PRESETS = [
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '1.5h', minutes: 90 },
  { label: '2h', minutes: 120 },
  { label: '3h', minutes: 180 },
] as const

type FormTab = 'entry' | 'food'

function isOpenTimer(endTime: string) {
  return !endTime
}

function matchesPreset(startTime: string, endTime: string, minutes: number) {
  if (!startTime || !endTime) return false
  return addMinutesToTime(startTime, minutes) === endTime
}

export function SessionForm({
  date,
  settings,
  bookings,
  sessions,
  initial,
  onClose,
  onSave,
  onRemoveBookings,
}: {
  date: string
  settings: AppSettings
  bookings: Booking[]
  sessions: Session[]
  initial?: Session | null
  onClose: () => void
  onSave: (input: SessionInput, id?: string) => Promise<void>
  onRemoveBookings?: (ids: string[]) => Promise<void>
}) {
  const { drinks: drinkItems, foods: foodItems } = useInventory()
  const { customers } = useCustomers()
  const [tab, setTab] = useState<FormTab>('entry')
  const [form, setForm] = useState<SessionInput>(() => {
    if (initial) {
      return {
        date: initial.date,
        name: initial.name,
        phone: initial.phone || '',
        type: normalizeSessionType(initial.type),
        console: initial.console,
        startTime: initial.startTime,
        endTime: initial.endTime,
        price: initial.price,
        drinks: initial.drinks,
        chips: initial.chips || 0,
        food: initial.food,
        drinkLines: initial.drinkLines || [],
        foodLines: initial.foodLines || [],
        paymentMode: initial.paymentMode,
        status: initial.status,
        pending: initial.pending,
        credit: initial.credit,
        cashPaid: initial.cashPaid,
        upiPaid: initial.upiPaid,
        alreadyPaid: initial.alreadyPaid,
        game: initial.game,
        friends: initial.friends || '',
        groupId: initial.groupId,
        released: initial.released,
      }
    }
    const blank = emptySession(date)
    const start = nowTimeValue()
    return {
      ...blank,
      startTime: start,
      endTime: addMinutesToTime(start, 60),
    }
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflicts, setConflicts] = useState<TimeBlock[] | null>(null)
  const [bookingsToClear, setBookingsToClear] = useState<string[]>([])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  const drinksTotal = useMemo(() => saleLinesTotal(form.drinkLines), [form.drinkLines])
  const foodTotal = useMemo(() => saleLinesTotal(form.foodLines), [form.foodLines])
  const cafeTotal = drinksTotal + foodTotal + (form.chips || 0)
  const total = useMemo(
    () => (form.price || 0) + cafeTotal,
    [form.price, cafeTotal],
  )

  // When bill or already-paid changes, refresh due amounts for Pending/Credit
  useEffect(() => {
    const due = Math.max(0, total - (form.alreadyPaid || 0))
    setForm((prev) => {
      if (prev.status === 'Pending') return { ...prev, pending: due }
      if (prev.status === 'Credit') return { ...prev, credit: due }
      return prev
    })
    // intentionally only when total / alreadyPaid change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, form.alreadyPaid])

  function set<K extends keyof SessionInput>(key: K, value: SessionInput[K]) {
    setForm((prev) => {
      const next = { ...prev, [key]: value }
      const already = key === 'alreadyPaid' ? Number(value) || 0 : Number(next.alreadyPaid) || 0
      const due = Math.max(0, total - already)
      if (key === 'status') {
        if (value === 'Pending') next.pending = due
        if (value === 'Credit') next.credit = due
      }
      if (key === 'alreadyPaid') {
        if (next.status === 'Pending') next.pending = due
        if (next.status === 'Credit') next.credit = due
      }
      return next
    })
  }

  async function clearBookings(ids: string[]) {
    const unique = Array.from(new Set(ids.filter(Boolean)))
    if (!unique.length || !onRemoveBookings) return
    await onRemoveBookings(unique)
  }

  function num(value: string) {
    const n = Number(value)
    return Number.isFinite(n) ? n : 0
  }

  async function commit(extraBookingIds: string[] = []) {
    setSaving(true)
    setError(null)
    try {
      await clearBookings([...bookingsToClear, ...extraBookingIds])
      await onSave(
        {
          ...form,
          ...withPickedGames(initial, splitGameNames(form.game)),
          phone: cleanPhone(form.phone),
          name: form.name.trim(),
          date,
          drinks: drinksTotal,
          food: foodTotal,
          drinkLines: form.drinkLines || [],
          foodLines: form.foodLines || [],
          alreadyPaid: form.alreadyPaid || 0,
          pending: form.status === 'Pending' ? form.pending || Math.max(0, total - (form.alreadyPaid || 0)) : 0,
          credit: form.status === 'Credit' ? form.credit || Math.max(0, total - (form.alreadyPaid || 0)) : 0,
        },
        initial?.id,
      )
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setSaving(false)
      setConflicts(null)
      setBookingsToClear([])
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) {
      setError('Customer name is required')
      setTab('entry')
      return
    }
    if (!isValidPhone(form.phone)) {
      setError('Phone number looks wrong — use 7 to 15 digits, or leave it empty')
      setTab('entry')
      return
    }
    if (!form.startTime) {
      setError('Start time is required')
      setTab('entry')
      return
    }
    const found = findConflicts({
      console: form.console,
      date,
      startTime: form.startTime,
      endTime: form.endTime,
      bookings,
      sessions,
      ignoreSessionIds: initial?.id ? [initial.id] : [],
    })
    const { sameNameBookings, needsOverride } = partitionConflicts(found, form.name)
    const sameIds = sameNameBookings.map((c) => c.id)
    if (needsOverride.length) {
      setBookingsToClear(sameIds)
      setConflicts(needsOverride)
      return
    }
    // Same-name booking only → assign without popup and drop the booking
    await commit(sameIds)
  }

  const cafeBits = [
    drinksTotal ? `Drinks ₹${drinksTotal}` : null,
    form.chips ? `Chips ₹${form.chips}` : null,
    foodTotal ? `Food ₹${foodTotal}` : null,
  ].filter(Boolean)

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
        <form
          onSubmit={submit}
          className="flex max-h-[min(94svh,100dvh)] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] sm:rounded-2xl sm:pb-0"
        >
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3 sm:px-5">
            <div>
              <h2 className="text-lg font-semibold">{initial ? 'Edit entry' : 'New entry'}</h2>
              <p className="text-sm text-[var(--muted)]">Entry + Food & Drinks · totals auto</p>
            </div>
            <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>

          <div className="flex gap-1 border-b border-[var(--line)] px-3 pt-2 sm:px-5">
            <button
              type="button"
              className={`rounded-t-xl px-4 py-2.5 text-sm font-semibold ${
                tab === 'entry'
                  ? 'bg-white text-[var(--ink)] shadow-[0_-1px_0_var(--line)_inset]'
                  : 'text-[var(--muted)]'
              }`}
              onClick={() => setTab('entry')}
            >
              Entry
            </button>
            <button
              type="button"
              className={`rounded-t-xl px-4 py-2.5 text-sm font-semibold ${
                tab === 'food'
                  ? 'bg-white text-[var(--ink)] shadow-[0_-1px_0_var(--line)_inset]'
                  : 'text-[var(--muted)]'
              }`}
              onClick={() => setTab('food')}
            >
              Food & Drinks
              {cafeTotal > 0 ? (
                <span className="ml-2 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs text-[var(--accent-strong)]">
                  ₹{cafeTotal}
                </span>
              ) : null}
            </button>
          </div>

          <div className="space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
            {tab === 'entry' ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <CustomerNameInput
                      id="name"
                      label="Full name"
                      value={form.name}
                      onChange={(name) => set('name', name)}
                      customers={customers}
                      placeholder="Type full name — suggestions appear"
                      autoFocus
                      required
                      onSelectCustomer={(c) => {
                        if (c.phone && !form.phone) set('phone', c.phone)
                      }}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="field-label" htmlFor="phone">
                      Phone (optional)
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      className="field"
                      value={form.phone || ''}
                      onChange={(e) => set('phone', e.target.value)}
                      placeholder="e.g. 98765 43210"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="field-label" htmlFor="friends">
                      Friends (optional)
                    </label>
                    <input
                      id="friends"
                      className="field"
                      value={form.friends}
                      onChange={(e) => set('friends', e.target.value)}
                      placeholder="If coming with friends"
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="type">
                      Type
                    </label>
                    <select
                      id="type"
                      className="field"
                      value={form.type}
                      onChange={(e) => set('type', e.target.value as SessionType)}
                    >
                      {settings.types.map((t) => {
                        const value = normalizeSessionType(t)
                        return (
                          <option key={value} value={value}>
                            {sessionTypeLabel(value)}
                          </option>
                        )
                      })}
                    </select>
                  </div>
                  <div>
                    <label className="field-label" htmlFor="console">
                      Console
                    </label>
                    <select
                      id="console"
                      className="field"
                      value={form.console}
                      onChange={(e) => set('console', e.target.value)}
                    >
                      {settings.consoles.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="field-label" htmlFor="start">
                      Start (12-hour)
                    </label>
                    <Time12Input
                      id="start"
                      value={form.startTime}
                      onChange={(startTime) => set('startTime', startTime)}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="end">
                      End (12-hour){isOpenTimer(form.endTime) ? ' · Open timer' : ''}
                    </label>
                    {isOpenTimer(form.endTime) ? (
                      <div className="rounded-xl border border-dashed border-orange-300 bg-orange-50 px-3 py-2.5 text-sm text-orange-900">
                        Open timer — plays until you tap End session
                      </div>
                    ) : (
                      <Time12Input
                        id="end"
                        value={form.endTime}
                        onChange={(endTime) => set('endTime', endTime)}
                      />
                    )}
                  </div>
                </div>

                <div>
                  <div className="field-label">Quick duration</div>
                  <div className="flex flex-wrap gap-2">
                    {DURATION_PRESETS.map((preset) => {
                      const selected = matchesPreset(form.startTime, form.endTime, preset.minutes)
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          className={`btn px-3 py-2 text-sm ${
                            selected
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                              : 'btn-ghost'
                          }`}
                          onClick={() => {
                            const start = form.startTime || nowTimeValue()
                            setForm((prev) => ({
                              ...prev,
                              startTime: start,
                              endTime: addMinutesToTime(start, preset.minutes),
                            }))
                          }}
                        >
                          {preset.label}
                        </button>
                      )
                    })}
                    <button
                      type="button"
                      className={`btn px-3 py-2 text-sm ${
                        isOpenTimer(form.endTime)
                          ? 'border-orange-400 bg-orange-100 text-orange-900'
                          : 'btn-ghost'
                      }`}
                      onClick={() => {
                        const start = form.startTime || nowTimeValue()
                        setForm((prev) => ({
                          ...prev,
                          startTime: start,
                          endTime: '',
                          price: prev.price || 0,
                        }))
                      }}
                    >
                      Open timer
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="field-label" htmlFor="price">
                      Play price
                    </label>
                    <input
                      id="price"
                      type="number"
                      min={0}
                      className="field"
                      value={form.price || ''}
                      onChange={(e) => set('price', num(e.target.value))}
                      placeholder="0"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="field-label" htmlFor="game">
                      Games (pick one or more)
                    </label>
                    <GamePicker
                      id="game"
                      value={form.game}
                      options={settings.games}
                      onChange={(next) => set('game', next)}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-4 py-3 text-left"
                  onClick={() => setTab('food')}
                >
                  <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Food & drinks
                  </div>
                  {cafeBits.length > 0 ? (
                    <div className="mt-1 text-sm font-medium text-[var(--ink)]">
                      {cafeBits.join(' · ')}
                    </div>
                  ) : (
                    <div className="mt-1 text-sm text-[var(--muted)]">
                      None yet — tap to add on Food & Drinks tab
                    </div>
                  )}
                  <div className="money mt-1 text-lg font-bold text-[var(--accent-strong)]">
                    ₹{cafeTotal}
                  </div>
                </button>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="field-label" htmlFor="pay">
                      Payment
                    </label>
                    <select
                      id="pay"
                      className="field"
                      value={form.paymentMode === 'Split' ? 'Cash' : form.paymentMode}
                      onChange={(e) => set('paymentMode', e.target.value as PaymentMode)}
                    >
                      {settings.paymentModes
                        .filter((m) => m !== 'Split')
                        .map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="field-label" htmlFor="status">
                      Status
                    </label>
                    <select
                      id="status"
                      className="field"
                      value={form.status}
                      onChange={(e) => set('status', e.target.value as SessionStatus)}
                    >
                      <option value="Paid">Paid</option>
                      <option value="Pending">Pending</option>
                      <option value="Credit">Credit</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="field-label" htmlFor="already-paid-entry">
                      Already paid (₹)
                    </label>
                    <input
                      id="already-paid-entry"
                      type="number"
                      min={0}
                      className="field"
                      value={form.alreadyPaid || ''}
                      onChange={(e) => set('alreadyPaid', num(e.target.value))}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="pending">
                      Pending (₹)
                    </label>
                    <input
                      id="pending"
                      type="number"
                      min={0}
                      className="field"
                      value={form.pending || ''}
                      onChange={(e) => {
                        const amount = num(e.target.value)
                        setForm((prev) => ({
                          ...prev,
                          pending: amount,
                          status: 'Pending',
                        }))
                      }}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="credit">
                      Credit (₹)
                    </label>
                    <input
                      id="credit"
                      type="number"
                      min={0}
                      className="field"
                      value={form.credit || ''}
                      onChange={(e) => {
                        const amount = num(e.target.value)
                        setForm((prev) => ({
                          ...prev,
                          credit: amount,
                          status: 'Credit',
                        }))
                      }}
                      placeholder="0"
                    />
                  </div>
                </div>
                <p className="text-xs text-[var(--muted)]">
                  Bill ₹{total} · due after already paid ₹
                  {Math.max(0, total - (form.alreadyPaid || 0))}
                </p>
              </>
            ) : (
              <>
                <SaleLinesPicker
                  title="Drinks"
                  items={drinkItems}
                  lines={form.drinkLines || []}
                  showStock
                  onChange={(drinkLines) =>
                    setForm((prev) => ({
                      ...prev,
                      drinkLines,
                      drinks: saleLinesTotal(drinkLines),
                    }))
                  }
                />

                <SaleLinesPicker
                  title="Food"
                  items={foodItems}
                  lines={form.foodLines || []}
                  onChange={(foodLines) =>
                    setForm((prev) => ({
                      ...prev,
                      foodLines,
                      food: saleLinesTotal(foodLines),
                    }))
                  }
                />

                <div>
                  <label className="field-label" htmlFor="chips">
                    Chips / other (₹)
                  </label>
                  <input
                    id="chips"
                    type="number"
                    min={0}
                    className="field"
                    value={form.chips || ''}
                    onChange={(e) => set('chips', num(e.target.value))}
                    placeholder="0"
                  />
                </div>
              </>
            )}

            <div className="rounded-xl bg-[var(--accent-soft)] px-4 py-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-strong)]">
                Total
              </div>
              <div className="money text-2xl font-bold text-[var(--accent-strong)]">₹{total}</div>
              <div className="mt-1 text-xs text-[var(--accent-strong)]/80">
                Play ₹{form.price || 0}
                {drinksTotal ? ` · Drinks ₹${drinksTotal}` : ''}
                {form.chips ? ` · Chips ₹${form.chips}` : ''}
                {foodTotal ? ` · Food ₹${foodTotal}` : ''}
              </div>
            </div>

            {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
          </div>

          <div className="flex gap-2 border-t border-[var(--line)] p-4 sm:px-5">
            <button type="button" className="btn btn-ghost flex-1" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary flex-1" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>

      {conflicts && (
        <ConflictDialog
          conflicts={conflicts}
          onCancel={() => {
            setConflicts(null)
            setBookingsToClear([])
          }}
          onOverride={() => {
            const overrideBookingIds = conflicts
              .filter((c) => c.kind === 'booking')
              .map((c) => c.id)
            void commit(overrideBookingIds)
          }}
        />
      )}
    </>
  )
}
