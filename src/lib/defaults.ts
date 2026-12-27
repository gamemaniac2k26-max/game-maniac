import type { AppSettings, GroupBundle, Session, SessionInput, StationLine } from '../types'
import { sessionTotal } from '../types'
import { addMinutesToTime, nowTimeValue } from './time'

export const DEFAULT_SETTINGS: AppSettings = {
  shopName: 'Gaming Zone',
  pin: '',
  consoles: [
    'PS-5',
    'PS-4',
    'PS-3',
    '55-PS-1',
    '55-PS-2',
    'Simulator-1',
    'PC-1',
    'PC-2',
    'PC-3',
  ],
  types: ['Solo', '2 Player', '3 Player', '4 Player'],
  paymentModes: ['Cash', 'UPI', 'Card'],
  games: [],
}

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function emptySession(date: string): SessionInput {
  return {
    date,
    name: '',
    type: 'Solo',
    console: DEFAULT_SETTINGS.consoles[0],
    startTime: '',
    endTime: '',
    price: 0,
    drinks: 0,
    chips: 0,
    food: 0,
    drinkLines: [],
    foodLines: [],
    paymentMode: 'Cash',
    status: 'Pending',
    pending: 0,
    credit: 0,
    game: '',
    friends: '',
    groupId: null,
  }
}

export function emptyStationLine(consoleName = DEFAULT_SETTINGS.consoles[0]): StationLine {
  const start = nowTimeValue()
  return {
    id: uid(),
    console: consoleName,
    startTime: start,
    endTime: addMinutesToTime(start, 60),
    price: 0,
    game: '',
  }
}

/** Draft group from a solo entry — keeps the same session id as system 1. */
export function soloToGroupDraft(session: Session): GroupBundle {
  const groupId = uid()
  return {
    groupId,
    name: session.name,
    friends: session.friends || '',
    type: '2 Player',
    paymentMode: session.paymentMode,
    status: session.status,
    pending: session.pending || 0,
    credit: session.credit || 0,
    drinks: session.drinks || 0,
    chips: session.chips || 0,
    food: session.food || 0,
    drinkLines: session.drinkLines || [],
    foodLines: session.foodLines || [],
    sessions: [{ ...session, groupId, type: '2 Player' }],
    total: sessionTotal(session),
    playTotal: session.price || 0,
  }
}
