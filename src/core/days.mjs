// Days and times as people say them, for lists that go by day. Pure.

const DAY = 24 * 60 * 60 * 1000;

export const dayStart = time => new Date(time).setHours(0, 0, 0, 0);

// The midnight after, also where a day has 23 or 25 hours.
export function nextDay(start) {
  const date = new Date(start);
  return date.setDate(date.getDate() + 1);
}

const format = options => { let made; return time => (made ??= new Intl.DateTimeFormat(undefined, options)).format(time); };
const weekday = format({ weekday: 'long' });
const date = format({ weekday: 'long', day: 'numeric', month: 'long' });
const dateAndYear = format({ day: 'numeric', month: 'long', year: 'numeric' });

export const shortDate = format({ weekday: 'short', day: 'numeric', month: 'short' });
export const clockText = format({ hour: 'numeric', minute: '2-digit' });

// start: a day's midnight.
export function dayLabel(start, now) {
  const gone = Math.round((dayStart(now) - start) / DAY);
  if (gone <= 0) return 'Today';
  if (gone === 1) return 'Yesterday';
  if (gone < 7) return weekday(start);
  return (new Date(start).getFullYear() === new Date(now).getFullYear() ? date : dateAndYear)(start);
}

// items: anything with a time, newest first. Returns [{ start, label, items }], a day each.
export function byDay(items, now) {
  const days = [];
  for (const item of items) {
    const start = dayStart(item.time || now);
    if (days.at(-1)?.start !== start) days.push({ start, label: dayLabel(start, now), items: [] });
    days.at(-1).items.push(item);
  }
  return days;
}
