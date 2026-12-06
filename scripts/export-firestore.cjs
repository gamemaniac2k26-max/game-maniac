// Export every Firestore collection (including subcollections) to firestore-export.json
// Usage: put serviceAccount.json next to this file, then:  npm install firebase-admin && node export.js
const admin = require('firebase-admin');
const fs = require('fs');

admin.initializeApp({ credential: admin.credential.cert(require(require('path').resolve(process.cwd(), 'serviceAccount.json'))) });
const db = admin.firestore();

// Convert Firestore-specific types into plain JSON
function clean(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof admin.firestore.Timestamp) return { __type: 'timestamp', value: value.toDate().toISOString() };
  if (value instanceof admin.firestore.GeoPoint) return { __type: 'geopoint', lat: value.latitude, lng: value.longitude };
  if (value instanceof admin.firestore.DocumentReference) return { __type: 'ref', path: value.path };
  if (Buffer.isBuffer(value)) return { __type: 'bytes', base64: value.toString('base64') };
  if (Array.isArray(value)) return value.map(clean);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = clean(v);
    return out;
  }
  return value;
}

async function exportCollection(colRef) {
  const result = {};
  const snap = await colRef.get();
  for (const doc of snap.docs) {
    const entry = { data: clean(doc.data()) };
    const subs = await doc.ref.listCollections();
    if (subs.length) {
      entry.subcollections = {};
      for (const sub of subs) entry.subcollections[sub.id] = await exportCollection(sub);
    }
    result[doc.id] = entry;
  }
  console.log(`  ${colRef.path}: ${snap.size} documents`);
  return result;
}

(async () => {
  const output = {};
  const collections = await db.listCollections();
  console.log(`Found ${collections.length} top-level collections`);
  for (const col of collections) output[col.id] = await exportCollection(col);
  fs.writeFileSync('firestore-export.json', JSON.stringify(output, null, 2));
  console.log('Done -> firestore-export.json');
  process.exit(0);
})().catch((err) => {
  console.error('Export failed:', err.message);
  if (/RESOURCE_EXHAUSTED|quota/i.test(err.message)) {
    console.error('Daily read quota is used up. Try again after it resets (1:30 PM IST).');
  }
  process.exit(1);
});
