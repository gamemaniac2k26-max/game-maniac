/** Phone numbers are optional. Keeps digits and a leading +, e.g. "+91 98765-43210" → "+919876543210". */
export function cleanPhone(input: string | undefined | null): string {
  const raw = String(input || '').trim()
  if (!raw) return ''
  const plus = raw.startsWith('+') ? '+' : ''
  return plus + raw.replace(/\D+/g, '')
}

/** Empty is fine (optional). Otherwise 7–15 digits. */
export function isValidPhone(input: string | undefined | null): boolean {
  const cleaned = cleanPhone(input)
  if (!cleaned) return true
  const digits = cleaned.replace(/\D/g, '')
  return digits.length >= 7 && digits.length <= 15
}

/** Readable form for tables: Indian 10-digit numbers as "98765 43210". */
export function formatPhone(input: string | undefined | null): string {
  const p = cleanPhone(input)
  if (!p) return ''
  const digits = p.replace(/\D/g, '')
  if (digits.length === 10 && !p.startsWith('+')) return `${digits.slice(0, 5)} ${digits.slice(5)}`
  if (p.startsWith('+91') && digits.length === 12) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`
  return p
}
