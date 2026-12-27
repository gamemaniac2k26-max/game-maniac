import { useMemo, useState } from 'react'
import { ChevronDown, Minus, Plus, Search, X } from 'lucide-react'
import { FOOD_MENU_GROUPS } from '../lib/foodMenu'
import type { InventoryItem, SaleLine } from '../types'
import { FOOD_MARGIN, foodBuyFromSell } from '../types'
import { useIsAdmin } from '../lib/role'

function lineKey(line: SaleLine) {
  return `${line.category}:${line.itemId}`
}

function groupItems(items: InventoryItem[]) {
  const map = new Map<string, InventoryItem[]>()
  for (const item of items) {
    const key = item.menuGroup?.trim() || 'Other'
    const list = map.get(key) || []
    list.push(item)
    map.set(key, list)
  }
  const preferred = FOOD_MENU_GROUPS as readonly string[]
  const keys = Array.from(map.keys()).sort((a, b) => {
    const ai = preferred.indexOf(a)
    const bi = preferred.indexOf(b)
    if (ai >= 0 && bi >= 0) return ai - bi
    if (ai >= 0) return -1
    if (bi >= 0) return 1
    return a.localeCompare(b)
  })
  return keys.map((group) => ({ group, items: map.get(group)! }))
}

export function SaleLinesPicker({
  title,
  items,
  lines,
  onChange,
  showStock,
}: {
  title: string
  items: InventoryItem[]
  lines: SaleLine[]
  onChange: (lines: SaleLine[]) => void
  showStock?: boolean
}) {
  const qtyMap = new Map(lines.map((l) => [lineKey(l), l.qty]))
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()

  const filteredItems = useMemo(() => {
    if (!q) return items
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.menuGroup || '').toLowerCase().includes(q),
    )
  }, [items, q])

  const grouped = useMemo(() => groupItems(items), [items])
  const useGroups = title === 'Food' && grouped.some((g) => g.group !== 'Other' || grouped.length > 1)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})

  function isOpen(group: string) {
    if (openGroups[group] !== undefined) return openGroups[group]
    return grouped
      .find((g) => g.group === group)
      ?.items.some((item) => (qtyMap.get(`${item.category}:${item.id}`) || 0) > 0)
  }

  function setQty(item: InventoryItem, qty: number) {
    const nextQty = Math.max(0, qty)
    const others = lines.filter((l) => !(l.itemId === item.id && l.category === item.category))
    if (nextQty === 0) {
      onChange(others)
      return
    }
    const buyPrice =
      item.category === 'food' ? foodBuyFromSell(item.sellPrice) : item.buyPrice || 0
    onChange([
      ...others,
      {
        itemId: item.id,
        name: item.name,
        category: item.category,
        qty: nextQty,
        sellPrice: item.sellPrice,
        buyPrice,
      },
    ])
  }

  function addOne(item: InventoryItem) {
    const qty = qtyMap.get(`${item.category}:${item.id}`) || 0
    setQty(item, qty + 1)
  }

  const isAdmin = useIsAdmin()
  const total = lines.reduce((sum, l) => sum + l.qty * l.sellPrice, 0)
  const profit = lines.reduce((sum, l) => sum + l.qty * (l.sellPrice - l.buyPrice), 0)
  const selectedItems = items.filter((item) => (qtyMap.get(`${item.category}:${item.id}`) || 0) > 0)

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--line)] px-3 py-3 text-sm text-[var(--muted)]">
        No {title.toLowerCase()} in inventory yet.{' '}
        {isAdmin ? 'Add them in Settings → Inventory / Food.' : 'Ask the admin to add them.'}
      </div>
    )
  }

  function qtyControls(item: InventoryItem) {
    const qty = qtyMap.get(`${item.category}:${item.id}`) || 0
    return (
      <div className="flex items-center gap-1 rounded-full border border-[var(--line)] bg-white p-0.5">
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--bg)] disabled:opacity-40"
          onClick={() => setQty(item, qty - 1)}
          disabled={qty <= 0}
          aria-label="Decrease"
        >
          <Minus size={15} />
        </button>
        <span className="money w-7 text-center text-sm font-bold">{qty}</span>
        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-white hover:opacity-90"
          onClick={() => setQty(item, qty + 1)}
          aria-label="Increase"
        >
          <Plus size={15} />
        </button>
      </div>
    )
  }

  function selectedRow(item: InventoryItem) {
    const qty = qtyMap.get(`${item.category}:${item.id}`) || 0
    return (
      <div
        key={`sel-${item.id}`}
        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-3 py-2.5"
      >
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{item.name}</div>
          <div className="text-xs text-[var(--muted)]">
            ₹{item.sellPrice} × {qty} = ₹{item.sellPrice * qty}
          </div>
        </div>
        {qtyControls(item)}
      </div>
    )
  }

  function browseRow(item: InventoryItem) {
    const qty = qtyMap.get(`${item.category}:${item.id}`) || 0
    return (
      <div
        key={item.id}
        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-white px-3 py-2.5"
      >
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => addOne(item)}
        >
          <div className="truncate text-sm font-semibold">{item.name}</div>
          <div className="text-xs text-[var(--muted)]">
            ₹{item.sellPrice}
            {item.menuGroup ? ` · ${item.menuGroup}` : ''}
            {showStock ? ` · stock ${item.stock}` : ''}
          </div>
        </button>
        {qty > 0 ? (
          qtyControls(item)
        ) : (
          <button
            type="button"
            className="btn btn-primary shrink-0 px-3 py-2 text-sm"
            onClick={() => addOne(item)}
          >
            <Plus size={14} /> Add
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="field-label mb-0">{title}</div>
        <div className="text-xs font-medium text-[var(--muted)]">
          ₹{total}
          {lines.length > 0 ? ` · ${lines.reduce((s, l) => s + l.qty, 0)} items` : ''}
          {isAdmin && title === 'Food' ? ` · ${FOOD_MARGIN * 100}%` : ''}
          {isAdmin && lines.length > 0 ? ` · profit ₹${Math.round(profit)}` : ''}
        </div>
      </div>

      <div className="relative">
        <Search
          size={16}
          className="pointer-events-none absolute left-3.5 top-1/2 z-[1] -translate-y-1/2 text-[var(--muted)]"
        />
        <input
          type="search"
          className="field py-3 !pl-11 !pr-10 text-base"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Type to find ${title.toLowerCase()}…`}
          autoComplete="off"
        />
        {query ? (
          <button
            type="button"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--bg)]"
            onClick={() => setQuery('')}
            aria-label="Clear search"
          >
            <X size={16} />
          </button>
        ) : null}
      </div>

      {selectedItems.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent-strong)]">
            Added ({selectedItems.length})
          </div>
          {selectedItems.map(selectedRow)}
        </div>
      )}

      {q ? (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            Search results ({filteredItems.length})
          </div>
          {filteredItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--line)] px-3 py-4 text-center text-sm text-[var(--muted)]">
              No match for “{query.trim()}”
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">{filteredItems.map(browseRow)}</div>
          )}
        </div>
      ) : useGroups ? (
        <div className="space-y-2">
          {grouped.map(({ group, items: groupList }) => {
            const open = Boolean(isOpen(group))
            const selected = groupList.reduce(
              (sum, item) => sum + (qtyMap.get(`${item.category}:${item.id}`) || 0),
              0,
            )
            return (
              <div key={group} className="overflow-hidden rounded-xl border border-[var(--line)]">
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 bg-[var(--bg)] px-3 py-3 text-left"
                  onClick={() =>
                    setOpenGroups((prev) => ({
                      ...prev,
                      [group]: !open,
                    }))
                  }
                >
                  <span className="text-sm font-semibold">
                    {group}
                    {selected > 0 ? (
                      <span className="ml-2 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent-strong)]">
                        ×{selected}
                      </span>
                    ) : null}
                  </span>
                  <ChevronDown
                    size={16}
                    className={`shrink-0 text-[var(--muted)] transition ${open ? 'rotate-180' : ''}`}
                  />
                </button>
                {open && (
                  <div className="space-y-2 border-t border-[var(--line)] bg-white p-2">
                    {groupList.map(browseRow)}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="max-h-72 space-y-2 overflow-y-auto">{items.map(browseRow)}</div>
      )}
    </div>
  )
}
