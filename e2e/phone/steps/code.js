// The code the reset email would carry.
const r = json(http.post(`http://localhost:${PORT}/test/recovery-code`, {
  headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: output.user.email }),
}).body);
if (!r.code) throw new Error('No reset code was sent');
output.code = r.code;
