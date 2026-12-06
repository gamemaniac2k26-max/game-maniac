// Load firestore-export.json (made by export.js) into MySQL.
// Usage: DB_HOST=... DB_USER=... DB_PASSWORD=... DB_NAME=... node import-data.mjs firestore-export.json
import fs from 'node:fs';
import mysql from 'mysql2/promise';

const file = process.argv[2] || 'firestore-export.json';
const dump = JSON.parse(fs.readFileSync(file, 'utf8'));

// Turn the export's typed values back into plain JSON the app understands
function plain(v) {
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') {
    if (v.__type === 'timestamp') return new Date(v.value).getTime();
    if (v.__type === 'geopoint') return { lat: v.lat, lng: v.lng };
    if (v.__type === 'ref') return v.path;
    if (v.__type === 'bytes') return v.base64;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  }
  return v;
}

const conn = await mysql.createConnection({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  charset: 'utf8mb4',
  multipleStatements: true,
});

for (const stmt of fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')
  .replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean)) {
  await conn.query(stmt);
}

const now = Date.now();
let total = 0;
for (const [col, docs] of Object.entries(dump)) {
  let n = 0;
  for (const [id, entry] of Object.entries(docs)) {
    await conn.query(
      'INSERT INTO documents (collection, id, data, updated_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)',
      [col, id, JSON.stringify(plain(entry.data)), now],
    );
    n++;
    if (entry.subcollections) console.warn(`  note: ${col}/${id} has subcollections (${Object.keys(entry.subcollections).join(', ')}) - not imported`);
  }
  await conn.query('INSERT INTO collection_versions (collection, version) VALUES (?, ?) ON DUPLICATE KEY UPDATE version = VALUES(version)', [col, now]);
  console.log(`${col}: ${n} documents`);
  total += n;
}
console.log(`Imported ${total} documents.`);
await conn.end();
