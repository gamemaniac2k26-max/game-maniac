// Firebase has been replaced by our own server (server.mjs + MySQL on Hostinger).
// This file keeps the old exports so the rest of the app did not need to change.
import { getApiDb, type Db } from './apiDb'

/** Cloud sync is always on: data is stored on the Hostinger server. */
export const isFirebaseConfigured: boolean = true

export async function getDb(): Promise<Db | null> {
  return getApiDb()
}
