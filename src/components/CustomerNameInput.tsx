import { useMemo, useRef, useState } from 'react'
import { UserRound } from 'lucide-react'
import type { Customer } from '../types'

export function CustomerNameInput({
  id = 'name',
  label = 'Name',
  value,
  onChange,
  customers,
  placeholder = 'Customer name',
  autoFocus,
  required,
  onSelectCustomer,
}: {
  id?: string
  label?: string
  value: string
  onChange: (name: string) => void
  customers: Customer[]
  placeholder?: string
  autoFocus?: boolean
  required?: boolean
  /** Called when a saved customer is picked from the suggestions. */
  onSelectCustomer?: (customer: Customer) => void
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const q = value.trim().toLowerCase()

  const suggestions = useMemo(() => {
    // Only suggest while typing — never dump the full recent list on focus
    if (!q) return []
    return customers
      .filter((c) => {
        const name = c.name.toLowerCase()
        // Skip exact match (already typed / selected)
        if (name === q || c.nameKey === q) return false
        return name.includes(q) || c.nameKey.includes(q)
      })
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1
        const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1
        if (aStarts !== bStarts) return aStarts - bStarts
        return b.lastVisitAt - a.lastVisitAt
      })
      .slice(0, 8)
  }, [customers, q])

  const showList = open && suggestions.length > 0

  return (
    <div ref={wrapRef} className="relative">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <UserRound
          size={15}
          className="pointer-events-none absolute left-3.5 top-1/2 z-[1] -translate-y-1/2 text-[var(--muted)]"
        />
        <input
          id={id}
          className="field !pl-11"
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            setOpen(true)
          }}
          onBlur={() => {
            // Allow click on suggestion before closing
            window.setTimeout(() => {
              if (!wrapRef.current?.contains(document.activeElement)) setOpen(false)
            }, 120)
          }}
          placeholder={placeholder}
          autoFocus={autoFocus}
          required={required}
          autoComplete="off"
        />
      </div>
      {showList && (
        <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[var(--line)] bg-white shadow-lg">
          {suggestions.map((c) => (
            <button
              key={c.id}
              type="button"
              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-[var(--bg)]"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(c.name)
                onSelectCustomer?.(c)
                setOpen(false)
              }}
            >
              <span className="font-medium text-[var(--ink)]">{c.name}</span>
              <span className="shrink-0 text-[11px] text-[var(--muted)]">Saved</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
