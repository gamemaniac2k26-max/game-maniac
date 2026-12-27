import { useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Check, ClipboardCopy, X } from 'lucide-react'
import { formatTime12 } from '../lib/time'
import type { Session } from '../types'

type Kind = 'food' | 'drink' | 'both'

interface Row {
  /** Rows of the same entry (solo, or a whole group) share this key */
  entry: string
  customer: string
  time: string
  item: string
  kind: 'Food' | 'Drink'
  qty: number | ''
  price: number | ''
  amount: number
}

function buildRows(sessions: Session[], kind: Kind): Row[] {
  const rows: Row[] = []
  const ordered = [...sessions].sort(
    (a, b) => (a.startTime || '').localeCompare(b.startTime || '') || a.createdAt - b.createdAt,
  )
  for (const s of ordered) {
    const time = s.startTime ? formatTime12(s.startTime) : ''
    const customer = (s.name || '').trim() || '—'
    const entry = s.groupId || s.id
    const add = (lines: Session['foodLines'], loose: number, label: 'Food' | 'Drink') => {
      if (lines && lines.length) {
        for (const l of lines) {
          rows.push({
            entry,
            customer,
            time,
            item: l.name,
            kind: label,
            qty: l.qty,
            price: l.sellPrice,
            amount: Math.round(l.qty * l.sellPrice * 100) / 100,
          })
        }
      } else if (loose > 0) {
        rows.push({ entry, customer, time, item: `${label} (amount only)`, kind: label, qty: '', price: '', amount: loose })
      }
    }
    if (kind !== 'drink') add(s.foodLines, s.food || 0, 'Food')
    if (kind !== 'food') add(s.drinkLines, s.drinks || 0, 'Drink')
  }
  return rows
}

/**
 * Admin: everything sold today (food and/or drinks) with the customer's name,
 * as a table that copies straight into Excel. Updates live with the dashboard.
 */
export function DayItemsDialog({
  date,
  sessions,
  onClose,
}: {
  date: string
  sessions: Session[]
  onClose: () => void
}) {
  const [kind, setKind] = useState<Kind>('food')
  const [copied, setCopied] = useState(false)
  const rows = useMemo(() => buildRows(sessions, kind), [sessions, kind])
  const totalQty = rows.reduce((s, r) => s + (typeof r.qty === 'number' ? r.qty : 0), 0)
  const totalAmount = Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100
  const showKind = kind === 'both'
  const label = (() => {
    try {
      return format(parseISO(date), 'EEE d MMM yyyy')
    } catch {
      return date
    }
  })()

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  useEffect(() => {
    setCopied(false)
  }, [kind, sessions])

  /**
   * Same layout as the shop's food sheet: Date | Name | Item | Price.
   * Quantity goes in front of the item ("2 Classic Masala Maggie"), price is the line total,
   * date and name only on an entry's first row, and one blank row after each entry.
   */
  function tsv(): string {
    const dateText = (() => {
      try {
        return format(parseISO(date), 'd-MMMM-yy')
      } catch {
        return date
      }
    })()
    const out: string[] = []
    let current: string | null = null
    for (const r of rows) {
      if (current !== null && r.entry !== current) out.push('')
      const first = r.entry !== current
      current = r.entry
      const qty = typeof r.qty === 'number' ? r.qty : 0
      const item = qty > 1 ? `${qty} ${r.item}` : r.item
      out.push([first ? dateText : '', first ? r.customer : '', item, r.amount].join('\t'))
    }
    if (out.length) out.push('')
    return out.join('\n')
  }

  async function copy() {
    const text = tsv()
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Fallback for browsers that block the clipboard API
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2500)
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Items sold today"
    >
      <div className="flex max-h-[92svh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
          <div>
            <h2 className="text-lg font-semibold">
              {kind === 'food' ? 'Food' : kind === 'drink' ? 'Drinks' : 'Food & drinks'} sold
            </h2>
            <p className="text-sm text-[var(--muted)]">{label} · updates live</p>
          </div>
          <button type="button" className="btn btn-ghost p-2" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-soft)] p-1" role="group" aria-label="Show">
            {(
              [
                ['food', 'Food'],
                ['drink', 'Drinks'],
                ['both', 'Both'],
              ] as [Kind, string][]
            ).map(([id, text]) => (
              <button
                key={id}
                type="button"
                aria-pressed={kind === id}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                  kind === id ? 'bg-white shadow-sm' : 'text-[var(--muted)]'
                }`}
                onClick={() => setKind(id)}
              >
                {text}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`btn px-3 py-2 text-sm ${
              copied ? 'border border-emerald-500 bg-emerald-600 text-white' : 'btn-primary'
            }`}
            onClick={() => void copy()}
            disabled={rows.length === 0}
          >
            {copied ? <Check size={15} /> : <ClipboardCopy size={15} />}
            {copied ? 'Copied — paste in Excel' : 'Copy for Excel'}
          </button>
          <p className="w-full text-xs text-[var(--muted)]">
            Copies as Date · Name · Item · Price (quantity in front of the item, total price), with a blank row after
            each entry — same as your food sheet.
          </p>
        </div>

        <div className="overflow-auto px-4 py-3">
          {rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--line)] px-3 py-8 text-center text-sm text-[var(--muted)]">
              Nothing sold yet {kind === 'drink' ? '(drinks)' : kind === 'food' ? '(food)' : ''} on this day.
            </p>
          ) : (
            <table className="w-full min-w-[560px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--muted)]">
                  <th className="border-b border-[var(--line)] px-2 py-2 font-semibold">#</th>
                  <th className="border-b border-[var(--line)] px-2 py-2 font-semibold">Customer</th>
                  <th className="border-b border-[var(--line)] px-2 py-2 font-semibold">Time</th>
                  {showKind && <th className="border-b border-[var(--line)] px-2 py-2 font-semibold">Type</th>}
                  <th className="border-b border-[var(--line)] px-2 py-2 font-semibold">Item</th>
                  <th className="border-b border-[var(--line)] px-2 py-2 text-right font-semibold">Qty</th>
                  <th className="border-b border-[var(--line)] px-2 py-2 text-right font-semibold">Price</th>
                  <th className="border-b border-[var(--line)] px-2 py-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.customer}-${r.item}-${i}`}>
                    <td className="border-b border-[var(--line)] px-2 py-2 text-[var(--muted)]">{i + 1}</td>
                    <td className="border-b border-[var(--line)] px-2 py-2 font-medium">{r.customer}</td>
                    <td className="whitespace-nowrap border-b border-[var(--line)] px-2 py-2">{r.time}</td>
                    {showKind && <td className="border-b border-[var(--line)] px-2 py-2">{r.kind}</td>}
                    <td className="border-b border-[var(--line)] px-2 py-2">{r.item}</td>
                    <td className="border-b border-[var(--line)] px-2 py-2 text-right">{r.qty}</td>
                    <td className="money border-b border-[var(--line)] px-2 py-2 text-right">{r.price === '' ? '' : `₹${r.price}`}</td>
                    <td className="money border-b border-[var(--line)] px-2 py-2 text-right font-semibold">₹{r.amount}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold">
                  <td className="px-2 py-2" colSpan={showKind ? 5 : 4}>
                    Total
                  </td>
                  <td className="px-2 py-2 text-right">{totalQty}</td>
                  <td />
                  <td className="money px-2 py-2 text-right">₹{totalAmount}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
