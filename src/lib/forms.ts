/** A picked Date as YYYY-MM-DD in the phone's own time zone. (toISOString() would shift the day.) */
export function toDateString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** YYYY-MM-DD as noon local time, so daylight-saving changes can't move the day. */
export function fromDateString(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

/**
 * Reads what someone typed into a number field. Returns null when empty, undefined when it isn't a usable number.
 * Accepts a decimal comma ("4,5") and thousands separators ("1,200").
 */
export function parseAmount(text: string, max = 99999): number | null | undefined {
  let t = text.trim();
  if (!t) return null;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return undefined;
  const n = Number(t);
  return n <= max ? n : undefined;
}
