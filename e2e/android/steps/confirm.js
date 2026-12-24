// Stands in for tapping the link in the confirmation email.
http.post(`http://localhost:${PORT}/test/confirm`, { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: output.person.email }) });
