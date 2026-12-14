function pad2(n: number) {
  return n < 10 ? '0' + n : String(n);
}

function localDay(d: Date) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Book day first. Clock is appended only when the row was saved on that same local day.
 * A backdated book date sorts as the day itself, with no time.
 */
export function bookDateSortKey(bookDate: string, createdAt?: string | null) {
  const book = String(bookDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(book)) return book;
  const t = Date.parse(String(createdAt || ''));
  if (!Number.isFinite(t)) return book;
  const d = new Date(t);
  if (localDay(d) !== book) return book;
  return `${book}T${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}
