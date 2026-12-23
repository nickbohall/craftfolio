// Reads the local database and fails unless the first row's "ok" is true.
const r = http.post(`http://localhost:${PORT}/test/sql`, { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sql: SQL }) });
const rows = json(r.body);
if (!rows[0] || rows[0].ok !== true) throw new Error(`Database check failed: ${SQL} gave ${r.body}`);
