import { useMemo, useState } from 'react'
import { CupSoda } from 'lucide-react'
import { downloadExcel } from '../../lib/exportTable'
import { itemsReport } from '../../lib/reports'
import type { InventoryCategory, InventoryItem } from '../../types'
import type { SharedProps } from './ReportsHub'
import { Card, Empty, ExcelButton, Metric, Metrics, type PeriodState, PeriodPicker, Table, resolvePeriod, rupee } from './ui'

export function DrinksTab({ sessions, today, inventory }: SharedProps & { inventory: InventoryItem[] }) {
  const [period, setPeriod] = useState<PeriodState>({ preset: 'month', from: today, to: today })
  const [category, setCategory] = useState<InventoryCategory>('drink')
  const p = resolvePeriod(period, today)
  const r = useMemo(() => itemsReport(sessions, inventory, p, category), [sessions, inventory, p.from, p.to, category]) // eslint-disable-line react-hooks/exhaustive-deps
  const isDrink = category === 'drink'

  return (
    <div className="space-y-4">
      <Card
        title={`${isDrink ? 'Cold drinks' : 'Food'} · ${p.label}`}
        icon={<CupSoda size={16} />}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-soft)] p-1">
              {(['drink', 'food'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`btn px-3 py-1 text-sm ${category === c ? 'bg-white shadow-sm' : 'border-0 bg-transparent'}`}
                  onClick={() => setCategory(c)}
                >
                  {c === 'drink' ? 'Drinks' : 'Food'}
                </button>
              ))}
            </div>
            <PeriodPicker value={period} onChange={setPeriod} today={today} />
            <ExcelButton
              onClick={() =>
                downloadExcel(`${category}-${p.from}-${p.to}`, [
                  {
                    name: isDrink ? 'Drinks' : 'Food',
                    rows: r.rows.map((x) => ({
                      Item: x.name,
                      Sold: x.sold,
                      Sales: x.sales,
                      Profit: x.profit,
                      'Margin %': x.margin ?? '',
                      ...(isDrink ? { 'In stock': x.stock ?? '', Low: x.low ? 'Yes' : '' } : {}),
                    })),
                  },
                ])
              }
            />
          </div>
        }
      >
        <Metrics>
          <Metric label={isDrink ? 'Drinks sold' : 'Items sold'} value={r.sold} />
          <Metric label="Sales" value={rupee(r.sales)} />
          <Metric label="Profit" value={rupee(r.profit)} tone="ok" />
          <Metric label="Best seller" value={r.bestSeller?.name || '—'} hint={r.bestSeller ? `${r.bestSeller.sold} sold` : undefined} />
          <Metric label="Best profit" value={r.bestProfit?.name || '—'} hint={r.bestProfit ? rupee(r.bestProfit.profit) : undefined} />
          {isDrink ? (
            <Metric label="Low stock" value={r.lowCount} tone={r.lowCount ? 'warn' : 'ok'} hint={`${r.lowStockLevel} or fewer left`} />
          ) : (
            <Metric label="Not sold" value={r.notSold} hint="menu items, 0 sold" />
          )}
        </Metrics>
      </Card>

      <Card title={isDrink ? 'Per drink' : 'Per item'}>
        {r.rows.length === 0 ? (
          <Empty>No {isDrink ? 'drinks' : 'food'} in inventory or sales yet.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{isDrink ? 'Drink' : 'Item'}</th>
                <th className="!text-right">Sold</th>
                <th className="!text-right">Sales</th>
                <th className="!text-right">Profit</th>
                <th className="!text-right">Margin</th>
                {isDrink && <th className="!text-right">In stock</th>}
              </tr>
            </thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.id} className={x.active ? '' : 'text-[var(--muted)]'}>
                  <td>
                    {x.name}
                    {r.bestSeller?.id === x.id && <span className="chip ml-1.5 bg-teal-100 text-teal-800">top</span>}
                    {!x.active && <span className="chip ml-1.5 bg-[var(--bg-soft)]">hidden</span>}
                  </td>
                  <td className={`text-right ${x.sold === 0 ? 'text-[var(--muted)]' : ''}`}>{x.sold}</td>
                  <td className="money text-right">{rupee(x.sales)}</td>
                  <td className="money text-right text-emerald-700">{rupee(x.profit)}</td>
                  <td className="text-right">{x.margin == null ? '—' : `${x.margin}%`}</td>
                  {isDrink && (
                    <td className={`text-right ${x.low ? 'font-semibold text-amber-700' : ''}`}>
                      {x.stock ?? '—'}
                      {x.low ? ' · low' : ''}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {r.unitemized > 0 && (
          <p className="text-xs text-[var(--muted)]">
            Plus {rupee(r.unitemized)} entered as a plain amount without picking items (not counted per item).
          </p>
        )}
      </Card>
    </div>
  )
}
