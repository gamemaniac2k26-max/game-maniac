import { useState } from 'react'
import { Plus } from 'lucide-react'
import { splitGameNames } from '../lib/games'

/**
 * Pick one or more games for an entry. Value is the comma-separated `game` text
 * (kept for older screens); the list comes from Settings → Setup → Games.
 */
export function GamePicker({
  value,
  options,
  onChange,
  id,
}: {
  value: string
  options: string[] | undefined
  onChange: (next: string) => void
  id?: string
}) {
  const selected = splitGameNames(value)
  const [other, setOther] = useState('')
  const isOn = (name: string) => selected.some((s) => s.toLowerCase() === name.toLowerCase())
  const all = [...(options || [])]
  for (const s of selected) if (!all.some((o) => o.toLowerCase() === s.toLowerCase())) all.push(s)

  function toggle(name: string) {
    const next = isOn(name)
      ? selected.filter((s) => s.toLowerCase() !== name.toLowerCase())
      : [...selected, name]
    onChange(next.join(', '))
  }

  function addOther() {
    const name = other.trim()
    if (!name) return
    if (!isOn(name)) onChange([...selected, name].join(', '))
    setOther('')
  }

  return (
    <div id={id} className="space-y-2">
      {all.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Games">
          {all.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={isOn(name)}
              className={`chip cursor-pointer border px-2.5 py-1 text-sm ${
                isOn(name)
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                  : 'border-[var(--line)] bg-white text-[var(--ink)]'
              }`}
              onClick={() => toggle(name)}
            >
              {name}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-[var(--muted)]">No games in the list yet. Type one below.</p>
      )}
      <div className="flex gap-2">
        <input
          className="field py-2 text-sm"
          value={other}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addOther()
            }
          }}
          placeholder="Other game…"
          aria-label="Other game"
        />
        <button type="button" className="btn btn-ghost shrink-0 px-3 py-2 text-sm" onClick={addOther}>
          <Plus size={14} /> Add
        </button>
      </div>
    </div>
  )
}
