// Makes an account on the local backend. PROJECTS, PAID and NEW come from the flow.
const made = json(http.post(`http://localhost:${PORT}/test/user`, {
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ projects: Number(PROJECTS), paid: PAID === 'true', new: NEW === 'true' }),
}).body);
output.user = made;
