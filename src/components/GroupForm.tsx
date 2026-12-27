import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { emptyStationLine, uid } from '../lib/defaults'
import { findConflicts, partitionConflicts, type TimeBlock } from '../lib/conflicts'
import { useCustomers } from '../hooks/useCustomers'
import { useInventory } from '../hooks/useInventory'
import { addMinutesToTime, nowTimeValue } from '../lib/time'
import type {
  AppSettings,
  Booking,
  GroupBundle,
  PaymentMode,
  SaleLine,
  Session,
  SessionInput,
  SessionStatus,
  StationLine,
} from '../types'
import { saleLinesTotal } from '../types'
import { ConflictDialog } from './ConflictDialog'
import { CustomerNameInput } from './CustomerNameInput'
import { SaleLinesPicker } from './SaleLinesPicker'
import { Time12Input } from './Time12Input'
import { GamePicker } from './GamePicker'
import { cleanPhone, isValidPhone } from '../lib/phone'

const DURATION_PRESETS = [
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '1.5h', minutes: 90 },
  { label: '2h', minutes: 120 },
  { label: '3h', minutes: 180 },
] as const

function matchesPreset(startTime: string, endTime: string, minutes: number) {
  if (!startTime || !endTime) return false
  return addMinutesToTime(startTime, minutes) === endTime
}

function num(value: string) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export function GroupForm({
  date,
  settings,
  bookings,
  sessions,
  initial,
  convertingSolo = false,
  onClose,
  onSave,
  onRemoveBookings,
}: {
  date: string
  settings: AppSettings
  bookings: Booking[]
  sessions: Session[]
  initial?: GroupBundle | null
  convertingSolo?: boolean
  onClose: () => void
  onSave: (payload: {
    groupId: string
    shared: Omit<SessionInput, 'console' | 'startTime' | 'endTime' | 'price' | 'game'>
    stations: StationLine[]
    existingIds: string[]
  }) => Promise<void>
  onRemoveBookings?: (ids: string[]) => Promise<void>
}) {
  const { drinks: drinkItems, foods: foodItems } = useInventory()
  const { customers } = useCustomers()
  const [name, setName] = useState(initial?.name || '')
  const [friends, setFriends] = useState(initial?.friends || '')
  const [phone, setPhone] = useState(() => initial?.sessions.find((s) => s.phone)?.phone || '')
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(initial?.paymentMode || 'Cash')
  const [status, setStatus] = useState<SessionStatus>(initial?.status || 'Pending')
  const [pending, setPending] = useState(initial?.pending || 0)
  const [credit, setCredit] = useState(initial?.credit || 0)
  const [drinkLines, setDrinkLines] = useState<SaleLine[]>(initial?.drinkLines || [])
  const [foodLines, setFoodLines] = useState<SaleLine[]>(initial?.foodLines || [])
  const [chips, setChips] = useState(initial?.chips || 0)

  const [stations, setStations] = useState<StationLine[]>(() => {
    if (initial?.sessions.length) {
      const mapped = initial.sessions.map((s) => ({
        id: s.id,
        console: s.console,
        startTime: s.startTime,
        endTime: s.endTime,
        price: s.price,
        game: s.game,
      }))
      if (convertingSolo && mapped.length === 1) {
        const primary = mapped[0]
        const nextConsole =
          settings.consoles.find((c) => c !== primary.console) ||
          settings.consoles[0] ||
          primary.console
        const extra = emptyStationLine(nextConsole)
        extra.startTime = primary.startTime || extra.startTime
        extra.endTime = primary.endTime || ''
        return [primary, extra]
      }
      return mapped
    }
    return [emptyStationLine(settings.consoles[0]), emptyStationLine(settings.consoles[1] || settings.consoles[0])]
  })
  const [tab, setTab] = useState<'entry' | 'food'>('entry')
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

  const playTotal = useMemo(() => stations.reduce((sum, s) => sum + (s.price || 0), 0), [stations])
  const drinks = useMemo(() => saleLinesTotal(drinkLines), [drinkLines])
  const food = useMemo(() => saleLinesTotal(foodLines), [foodLines])
  const grandTotal = playTotal + drinks + chips + food
  const existingIds = initial?.sessions.map((s) => s.id) || []

  const [alreadyPaid, setAlreadyPaid] = useState(initial?.sessions[0]?.alreadyPaid || 0)

  useEffect(() => {
    const due = Math.max(0, grandTotal - (alreadyPaid || 0))
    if (status === 'Pending') setPending(due)
    if (status === 'Credit') setCredit(due)
  }, [grandTotal, alreadyPaid, status])

  async function clearBookings(ids: string[]) {
    const unique = Array.from(new Set(ids.filter(Boolean)))
    if (!unique.length || !onRemoveBookings) return
    await onRemoveBookings(unique)
  }

  function updateStation(id: string, patch: Partial<StationLine>) {
    setStations((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }

  function applyStationDuration(id: string, minutes: number | null) {
    setStations((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s
        const start = s.startTime || nowTimeValue()
        return {
          ...s,
          startTime: start,
          endTime: minutes == null ? '' : addMinutesToTime(start, minutes),
        }
      }),
    )
  }

  async function commit(extraBookingIds: string[] = []) {
    setSaving(true)
    setError(null)
    try {
      await clearBookings([...bookingsToClear, ...extraBookingIds])
      const groupId = initial?.groupId || uid()
      const n = stations.length
      const type =
        n <= 1 ? 'Solo' : n === 2 ? '2 Player' : n === 3 ? '3 Player' : '4 Player'
      await onSave({
        groupId,
        shared: {
          date,
          name: name.trim(),
          phone: cleanPhone(phone),
          type: convertingSolo || !initial ? type : initial.type || type,
          drinks,
          chips,
          food,
          drinkLines,
          foodLines,
          paymentMode,
          status,
          alreadyPaid: alreadyPaid || 0,
          pending:
            status === 'Pending'
              ? pending || Math.max(0, grandTotal - (alreadyPaid || 0))
              : 0,
          credit:
            status === 'Credit'
              ? credit || Math.max(0, grandTotal - (alreadyPaid || 0))
              : 0,
          friends: friends.trim(),
          groupId,
        },
        stations,
        existingIds,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save group')
    } finally {
      setSaving(false)
      setConflicts(null)
      setBookingsToClear([])
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      setError('Group / customer name is required')
      return
    }
    if (!isValidPhone(phone)) {
      setError('Phone number looks wrong — use 7 to 15 digits, or leave it empty')
      return
    }
    if (stations.length === 0) {
      setError('Add at least one system')
      return
    }
    const found: TimeBlock[] = []
    for (const station of stations) {
      found.push(
        ...findConflicts({
          console: station.console,
          date,
          startTime: station.startTime,
          endTime: station.endTime,
          bookings,
          sessions,
          ignoreSessionIds: existingIds,
        }),
      )
    }
    const unique = Array.from(new Map(found.map((c) => [`${c.kind}-${c.id}`, c])).values())
    const { sameNameBookings, needsOverride } = partitionConflicts(unique, name)
    const sameIds = sameNameBookings.map((c) => c.id)
    if (needsOverride.length) {
      setBookingsToClear(sameIds)
      setConflicts(needsOverride)
      return
    }
    await commit(sameIds)
  }

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={submit}
        className="flex max-h-[min(94svh,100dvh)] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] sm:rounded-2xl sm:pb-0"
      >
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-lg font-semibold">
              {convertingSolo ? 'Convert to group' : initial ? 'Edit group' : 'New group'}
            </h2>
            <p className="text-sm text-[var(--muted)]">
              {convertingSolo
                ? 'Solo kept as system 1 — add more systems, then it moves to Groups'
                : 'Entry + Food & Drinks · one payment total'}
            </p>
          </div>
          <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex gap-1 border-b border-[var(--line)] px-3 pt-2 sm:px-5">
          <button
            type="button"
            className={`rounded-t-xl px-4 py-2.5 text-sm font-semibold ${
              tab === 'entry' ? 'bg-white text-[var(--ink)]' : 'text-[var(--muted)]'
            }`}
            onClick={() => setTab('entry')}
          >
            Entry
          </button>
          <button
            type="button"
            className={`rounded-t-xl px-4 py-2.5 text-sm font-semibold ${
              tab === 'food' ? 'bg-white text-[var(--ink)]' : 'text-[var(--muted)]'
            }`}
            onClick={() => setTab('food')}
          >
            Food & Drinks
            {drinks + chips + food > 0 ? (
              <span className="ml-2 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs text-[var(--accent-strong)]">
                ₹{drinks + chips + food}
              </span>
            ) : null}
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
          {tab === 'entry' ? (
          <>
          <CustomerNameInput
            id="g-name"
            label="Group / lead full name"
            value={name}
            onChange={setName}
            customers={customers}
            placeholder="Type full name — suggestions appear"
            autoFocus
            required
            onSelectCustomer={(c) => {
              if (c.phone && !phone) setPhone(c.phone)
            }}
          />

          <div>
            <label className="field-label" htmlFor="g-phone">
              Phone (optional)
            </label>
            <input
              id="g-phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              className="field"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 98765 43210"
            />
          </div>

          <div>
            <label className="field-label" htmlFor="g-friends">
              Friends in group
            </label>
            <input
              id="g-friends"
              className="field"
              value={friends}
              onChange={(e) => setFriends(e.target.value)}
              placeholder="Kunj, Yug, Radhe"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="field-label mb-0">Systems assigned</div>
              <button
                type="button"
                className="btn btn-ghost px-3 py-1.5 text-sm"
                onClick={() => {
                  const nextConsole =
                    stations[stations.length - 1]?.console || settings.consoles[0]
                  setStations((prev) => [...prev, emptyStationLine(nextConsole)])
                }}
              >
                <Plus size={14} /> Add system
              </button>
            </div>

            <div className="space-y-3">
              {stations.map((station, index) => (
                <div key={station.id} className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="text-sm font-semibold">System {index + 1}</div>
                    {stations.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-danger p-1.5"
                        onClick={() => setStations((prev) => prev.filter((s) => s.id !== station.id))}
                        aria-label="Remove system"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <label className="field-label">Console</label>
                      <select
                        className="field"
                        value={station.console}
                        onChange={(e) => updateStation(station.id, { console: e.target.value })}
                      >
                        {settings.consoles.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="field-label">Start (12-hour)</label>
                      <Time12Input
                        value={station.startTime}
                        onChange={(startTime) => updateStation(station.id, { startTime })}
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="field-label">
                        End (12-hour){!station.endTime ? ' · Open timer' : ''}
                      </label>
                      {!station.endTime ? (
                        <div className="rounded-xl border border-dashed border-orange-300 bg-orange-50 px-3 py-2.5 text-sm text-orange-900">
                          Open timer — plays until you end this system
                        </div>
                      ) : (
                        <Time12Input
                          value={station.endTime}
                          onChange={(endTime) => updateStation(station.id, { endTime })}
                        />
                      )}
                    </div>
                    <div className="col-span-2">
                      <div className="field-label">Duration for this system</div>
                      <div className="flex flex-wrap gap-2">
                        {DURATION_PRESETS.map((preset) => {
                          const selected = matchesPreset(
                            station.startTime,
                            station.endTime,
                            preset.minutes,
                          )
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              className={`btn px-3 py-1.5 text-sm ${
                                selected
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                                  : 'btn-ghost'
                              }`}
                              onClick={() => applyStationDuration(station.id, preset.minutes)}
                            >
                              {preset.label}
                            </button>
                          )
                        })}
                        <button
                          type="button"
                          className={`btn px-3 py-1.5 text-sm ${
                            !station.endTime
                              ? 'border-orange-400 bg-orange-100 text-orange-900'
                              : 'btn-ghost'
                          }`}
                          onClick={() => applyStationDuration(station.id, null)}
                        >
                          Open timer
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="field-label">Play price</label>
                      <input
                        type="number"
                        min={0}
                        className="field"
                        value={station.price || ''}
                        onChange={(e) => updateStation(station.id, { price: num(e.target.value) })}
                        placeholder="0"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="field-label">Games (pick one or more)</label>
                      <GamePicker
                        value={station.game}
                        options={settings.games}
                        onChange={(next) => updateStation(station.id, { game: next })}
                      />
                    </div>
                  </div>
                </div>
              ))}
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
            <div className="mt-1 text-sm font-medium text-[var(--ink)]">
              {[
                drinks ? `Drinks ₹${drinks}` : null,
                chips ? `Chips ₹${chips}` : null,
                food ? `Food ₹${food}` : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'None yet — tap to add'}
            </div>
            <div className="money mt-1 text-lg font-bold text-[var(--accent-strong)]">
              ₹{drinks + chips + food}
            </div>
          </button>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Payment</label>
              <select
                className="field"
                value={paymentMode === 'Split' ? 'Cash' : paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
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
              <label className="field-label">Status</label>
              <select
                className="field"
                value={status}
                onChange={(e) => {
                  const next = e.target.value as SessionStatus
                  setStatus(next)
                  const due = Math.max(0, grandTotal - (alreadyPaid || 0))
                  if (next === 'Pending') setPending(due)
                  if (next === 'Credit') setCredit(due)
                }}
              >
                <option value="Paid">Paid</option>
                <option value="Pending">Pending</option>
                <option value="Credit">Credit</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="field-label">Already paid (₹)</label>
              <input
                type="number"
                min={0}
                className="field"
                value={alreadyPaid || ''}
                onChange={(e) => {
                  const paid = num(e.target.value)
                  setAlreadyPaid(paid)
                  const due = Math.max(0, grandTotal - paid)
                  if (status === 'Pending') setPending(due)
                  if (status === 'Credit') setCredit(due)
                }}
                placeholder="0"
              />
            </div>
            <div>
              <label className="field-label">Pending (₹)</label>
              <input
                type="number"
                min={0}
                className="field"
                value={pending || ''}
                onChange={(e) => {
                  setPending(num(e.target.value))
                  setStatus('Pending')
                }}
                placeholder="0"
              />
            </div>
            <div>
              <label className="field-label">Credit (₹)</label>
              <input
                type="number"
                min={0}
                className="field"
                value={credit || ''}
                onChange={(e) => {
                  setCredit(num(e.target.value))
                  setStatus('Credit')
                }}
                placeholder="0"
              />
            </div>
          </div>
          <p className="text-xs text-[var(--muted)]">
            Bill ₹{grandTotal} · due after already paid ₹
            {Math.max(0, grandTotal - (alreadyPaid || 0))}
          </p>
          </>
          ) : (
          <>
          <SaleLinesPicker
            title="Drinks"
            items={drinkItems}
            lines={drinkLines}
            showStock
            onChange={setDrinkLines}
          />

          <SaleLinesPicker
            title="Food"
            items={foodItems}
            lines={foodLines}
            onChange={setFoodLines}
          />

          <div>
            <label className="field-label">Chips / other (₹)</label>
            <input
              type="number"
              min={0}
              className="field"
              value={chips || ''}
              onChange={(e) => setChips(num(e.target.value))}
              placeholder="0"
            />
          </div>
          </>
          )}

          <div className="rounded-xl bg-[var(--accent-soft)] px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-strong)]">
              Group total · {stations.length} system{stations.length === 1 ? '' : 's'}
            </div>
            <div className="money text-2xl font-bold text-[var(--accent-strong)]">₹{grandTotal}</div>
            <div className="mt-1 text-xs text-[var(--accent-strong)]">
              {[
                `Play ₹${playTotal}`,
                drinks ? `Drinks ₹${drinks}` : null,
                chips ? `Chips ₹${chips}` : null,
                food ? `Food ₹${food}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>

          {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        </div>

        <div className="flex gap-2 border-t border-[var(--line)] p-4 sm:px-5">
          <button type="button" className="btn btn-ghost flex-1" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary flex-1" disabled={saving}>
            {saving ? 'Saving…' : 'Save group'}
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
