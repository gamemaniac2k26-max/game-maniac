# Game Maniac — Gaming Zone café dashboard

React + Vite + Tailwind dashboard for sessions, bookings, food & drinks, expenses and fund entries.

**Hosting:** one Node.js app on Hostinger. `server.mjs` (Express) serves the built site from `dist/`
and a small JSON API under `/api`. Data is stored in **MySQL** (Hostinger). Firebase is no longer used.

```
Browser (React)  ──fetch /api──►  server.mjs (Express)  ──►  MySQL
```

- `src/lib/apiDb.ts` — same function names the app used from `firebase/firestore`
  (`doc`, `collection`, `query`, `where`, `getDoc(s)`, `setDoc`, `deleteDoc`, `onSnapshot`),
  backed by the API. Live updates poll a per-collection version every 4 s (16 s in background tabs).
- `src/lib/storage.ts` — unchanged app logic; only its imports point to `apiDb.ts`.
- `schema.sql` — 2 tables (`documents`, `collection_versions`); created automatically on server start.

## Local development
```bash
npm install
cp .env.example .env        # fill DB_* for a local MySQL
npm run build && npm start  # http://localhost:3000
```
For hot reload, run `npm start` and in another terminal `npm run dev`
(set `VITE_API_BASE=http://localhost:3000/api` in `.env`).

## Deploy on Hostinger
1. hPanel → **Databases → MySQL Databases**: create a database and user.
2. hPanel → **Websites → Web Apps → Add**: import this GitHub repo.
   - Framework / app type: **Express** (Node.js), Node **20+**
   - Build command: `npm run build`   ·   Start / entry: `npm start` (`server.mjs`)
3. **Environment variables:** `DB_HOST`, `DB_PORT` (3306), `DB_USER`, `DB_PASSWORD`, `DB_NAME`.
   Optional `APP_TOKEN` (also set `VITE_APP_TOKEN` to the same value before building).
4. Deploy. Pushes to `main` redeploy automatically.

## Moving data from Firestore (one time)
1. Firebase Console → Project settings → Service accounts → **Generate new private key**
   → save as `serviceAccount.json` in a folder **outside git** (it is also git-ignored).
2. In that folder: `npm init -y && npm install firebase-admin`, copy `scripts/export-firestore.cjs` there,
   run `node export-firestore.cjs` → `firestore-export.json`.
   (Free plan: if the daily read quota is used up, run it after the reset at 1:30 PM IST.)
3. Import into MySQL (enable **Remote MySQL** for your IP in hPanel first):
   ```bash
   DB_HOST=... DB_USER=... DB_PASSWORD=... DB_NAME=... npm run import-data -- firestore-export.json
   ```

## Logins and roles
- **Admin** logs in on the *Admin* tab with the shop PIN (Settings → Setup → Admin PIN).
  If no PIN is set, the admin password is `ADMIN_PASSWORD` (env), defaulting to the old Settings password.
  Admin access is unchanged: everything, including Settings (still behind the Settings password).
- **Employees** log in on the *Employee* tab with a username + password created by the admin in
  **Settings → Staff** (create, edit, reset password, deactivate / reactivate). Passwords are stored as scrypt hashes.
- Employees get the operational dashboard only: add / edit / end / pause entries and groups, collect payment,
  bookings, customers autocomplete, selling food & drinks (stock goes down).
  They do **not** get: Settings, Reports, Fund, Expenses, P&L, the Excel export, purchase costs (`buyPrice`),
  the admin PIN, or entries older than yesterday.
- This is enforced **on the server** (`server/policy.mjs`), not just hidden in the UI:
  every `/api` call needs a login token; employee requests to `expenses`, `fundEntries`, `/api/admin/*`
  or any unknown collection get 403; `meta/settings` is returned without the PIN and is read-only;
  inventory and session lines are returned with `buyPrice: 0` and the real cost is restored on save;
  inventory writes may only change `stock`; sessions are limited to yesterday → tomorrow and bookings to
  yesterday → 90 days ahead. Deactivating an employee or resetting their password signs them out at once.
- Logins last per browser tab (like the old PIN) and expire after 24 h without use. Repeated wrong PINs /
  passwords lock that login for 15 minutes.

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/auth/info` | anyone | shop name for the login screen |
| `POST /api/auth/login` | anyone | `{mode:'admin', pin}` or `{mode:'employee', username, password}` → `{token, user}` |
| `GET /api/auth/me`, `POST /api/auth/logout` | logged in | current user / sign out |
| `GET/POST /api/admin/employees`, `PATCH /api/admin/employees/:id` | admin | list, create, edit / reset password / `active` |

Send the token as `Authorization: Bearer <token>`.

## API
| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/api/:col` | `?where=[["date","==","2026-12-06"]]` | `{ version, docs:[{id,data}] }` |
| GET | `/api/:col/_version` | | `{ version }` |
| GET | `/api/:col/:id` | | `{ exists, id, data }` or 404 |
| PUT | `/api/:col/:id` | `{ data, merge }` | `{ ok }` |
| DELETE | `/api/:col/:id` | | `{ ok }` |

Collections: `sessions`, `bookings`, `customers`, `inventory`, `expenses`, `fundEntries`, `meta` (doc `settings`).

**Security:** every data call requires a login (see *Logins and roles*).
