import { useMemo, useState } from 'react'
import { Pencil, Plus, Trash2, UtensilsCrossed } from 'lucide-react'
import { FOOD_MENU_GROUPS } from '../lib/foodMenu'
import { useInventory } from '../hooks/useInventory'
import type { InventoryCategory, InventoryItem } from '../types'
import { FOOD_MARGIN, drinkProfitPercent, foodBuyFromSell } from '../types'

function num(value: string) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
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

export function InventoryManager({ category }: { category: InventoryCategory }) {
  const { byCategory, upsert, remove, loadCafeFoodMenu } = useInventory()
  const items = byCategory(category)
  const [editing, setEditing] = useState<InventoryItem | null>(null)
  const [name, setName] = useState('')
  const [menuGroup, setMenuGroup] = useState('')
  const [buyPrice, setBuyPrice] = useState(0)
  const [sellPrice, setSellPrice] = useState(0)
  const [stock, setStock] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  const [seeding, setSeeding] = useState(false)

  const isDrink = category === 'drink'
  const title = isDrink ? 'Drinks inventory' : 'Food menu'
  const subtitle = isDrink
    ? 'Add stock with buy & sell price. Profit % is calculated automatically.'
    : `Game Maniac café menu · ${FOOD_MARGIN * 100}% profit margin`

  const grouped = useMemo(() => groupItems(items), [items])

  const profitPct = useMemo(() => {
    if (!isDrink) return FOOD_MARGIN * 100
    return Math.round(drinkProfitPercent(buyPrice, sellPrice) * 10) / 10
  }, [isDrink, buyPrice, sellPrice])

  function resetForm() {
    setEditing(null)
    setName('')
    setMenuGroup('')
    setBuyPrice(0)
    setSellPrice(0)
    setStock(0)
  }

  function startEdit(item: InventoryItem) {
    setEditing(item)
    setName(item.name)
    setMenuGroup(item.menuGroup || '')
    setBuyPrice(item.buyPrice)
    setSellPrice(item.sellPrice)
    setStock(item.stock)
  }

  async function save() {
    if (!name.trim() || sellPrice <= 0) {
      setMessage('Name and selling price are required')
      return
    }
    await upsert(
      {
        name: name.trim(),
        category,
        menuGroup: isDrink ? '' : menuGroup.trim(),
        buyPrice: isDrink ? buyPrice : foodBuyFromSell(sellPrice),
        sellPrice,
        stock: isDrink ? stock : 0,
        active: true,
      },
      editing?.id,
    )
    setMessage(editing ? 'Updated' : 'Added')
    resetForm()
    setTimeout(() => setMessage(null), 1500)
  }

  async function seedMenu() {
    if (
      !confirm(
        items.length
          ? 'Replace the current food menu with the Game Maniac menu card (Dec 2026 prices, rounded to ₹10)? Items not on the card are removed.'
          : 'Load the Game Maniac food menu now?',
      )
    ) {
      return
    }
    setSeeding(true)
    try {
      await loadCafeFoodMenu()
      setMessage('Food menu loaded')
      setTimeout(() => setMessage(null), 2000)
    } finally {
      setSeeding(false)
    }
  }

  return (
    <div className="space-y-4">
      <section className="surface p-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">{subtitle}</p>
        {!isDrink && (
          <button
            type="button"
            className="btn btn-primary mt-3 w-full sm:w-auto"
            disabled={seeding}
            onClick={() => void seedMenu()}
          >
            <UtensilsCrossed size={16} />
            {seeding ? 'Loading…' : 'Load Game Maniac menu'}
          </button>
        )}
      </section>

      <section className="surface space-y-3 p-4">
        <h3 className="font-semibold">{editing ? 'Edit item' : 'Add item'}</h3>
        {!isDrink && (
          <div>
            <label className="field-label">Category</label>
            <input
              className="field"
              list="food-menu-groups"
              value={menuGroup}
              onChange={(e) => setMenuGroup(e.target.value)}
              placeholder="e.g. Pizza / Burgers / Maggie"
            />
            <datalist id="food-menu-groups">
              {FOOD_MENU_GROUPS.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </div>
        )}
        <div>
          <label className="field-label">Name</label>
          <input
            className="field"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isDrink ? 'e.g. Coke 750ml / Water bottle' : 'e.g. Classic Margherita'}
          />
        </div>
        <div className={`grid gap-3 ${isDrink ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {isDrink && (
            <div>
              <label className="field-label">Buying price</label>
              <input
                type="number"
                min={0}
                className="field"
                value={buyPrice || ''}
                onChange={(e) => setBuyPrice(num(e.target.value))}
                placeholder="0"
              />
            </div>
          )}
          <div>
            <label className="field-label">Selling price</label>
            <input
              type="number"
              min={0}
              className="field"
              value={sellPrice || ''}
              onChange={(e) => setSellPrice(num(e.target.value))}
              placeholder="0"
            />
          </div>
        </div>
        {isDrink && (
          <div>
            <label className="field-label">Stock qty</label>
            <input
              type="number"
              min={0}
              className="field"
              value={stock || ''}
              onChange={(e) => setStock(num(e.target.value))}
              placeholder="0"
            />
          </div>
        )}
        <div className="rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent-strong)]">
          {isDrink ? (
            <>
              Profit / unit: ₹{Math.max(0, sellPrice - buyPrice)} · Profit %: {profitPct}%
            </>
          ) : (
            <>
              Cost (auto): ₹{foodBuyFromSell(sellPrice)} · Profit / unit: ₹
              {Math.round(sellPrice * FOOD_MARGIN * 100) / 100} ({FOOD_MARGIN * 100}%)
            </>
          )}
        </div>
        <div className="flex gap-2">
          {editing && (
            <button type="button" className="btn btn-ghost flex-1" onClick={resetForm}>
              Cancel
            </button>
          )}
          <button type="button" className="btn btn-primary flex-1" onClick={() => void save()}>
            <Plus size={16} />
            {editing ? 'Update' : 'Add'}
          </button>
        </div>
        {message && <p className="text-center text-sm text-[var(--ok)]">{message}</p>}
      </section>

      <section className="space-y-3">
        {items.length === 0 && (
          <div className="surface px-4 py-8 text-center text-sm text-[var(--muted)]">
            No items yet.{' '}
            {isDrink
              ? 'Add your first drink above.'
              : 'Tap “Load Game Maniac menu” or add items above.'}
          </div>
        )}
        {grouped.map(({ group, items: groupList }) => (
          <div key={group} className="space-y-2">
            {!isDrink && (
              <div className="px-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                {group} · {groupList.length}
              </div>
            )}
            {groupList.map((item) => {
              const pct = isDrink
                ? Math.round(drinkProfitPercent(item.buyPrice, item.sellPrice) * 10) / 10
                : FOOD_MARGIN * 100
              const unitProfit = item.sellPrice - item.buyPrice
              return (
                <article key={item.id} className="surface flex items-start justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <div className="font-semibold">{item.name}</div>
                    <div className="mt-1 text-sm text-[var(--muted)]">
                      Sell ₹{item.sellPrice}
                      {isDrink ? ` · Buy ₹{item.buyPrice} · Stock {item.stock}` : ''}
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[var(--ok)]">
                      Profit ₹{Math.round(unitProfit * 100) / 100} / unit ({pct}%)
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="btn btn-ghost p-2"
                      onClick={() => startEdit(item)}
                      aria-label="Edit"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger p-2"
                      onClick={() => {
                        if (confirm(`Delete ${item.name}?`)) void remove(item.id)
                      }}
                      aria-label="Delete"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        ))}
      </section>
    </div>
  )
}
