// Sets the signal between the app and the backend: on, off, lost or slow.
http.post(`http://localhost:${PORT}/test/signal`, { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: MODE }) });
