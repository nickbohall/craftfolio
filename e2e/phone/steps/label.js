// What the AI reads from the next label photo.
http.post(`http://localhost:${PORT}/test/next-scan`, {
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ text: JSON.stringify({ material_type: 'yarn', brand: 'Malabrigo', name: 'Rios', color_name: 'Aguas', color_code: '855', fiber_content: '100% superwash merino', yarn_weight: 'Worsted (4)' }) }),
});
