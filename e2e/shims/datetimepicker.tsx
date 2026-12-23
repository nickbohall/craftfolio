// @ts-nocheck
import React from 'react';
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export default function DateTimePicker({ value, maximumDate, minimumDate, onChange }) {
  return (
    <input type="date" aria-label="Date picker" defaultValue={iso(value)} max={maximumDate && iso(maximumDate)} min={minimumDate && iso(minimumDate)}
      style={{ fontSize: 18, padding: 10, margin: 8 }}
      onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-').map(Number); onChange({ type: 'set' }, new Date(y, m - 1, d, 12)); } }} />
  );
}
