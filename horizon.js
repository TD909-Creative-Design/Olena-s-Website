// Dates in the studio's time zone and the online booking horizon. Online booking runs from today up to and including
// the same day two calendar months later (Europe/Amsterdam). When that month is shorter, the horizon is its last day:
// 31 December -> 28 February (29 in a leap year). One function serves the website, the availability API and the
// server-side check of every booking.
const amsterdam = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export const ONLINE_BOOKING_MONTHS = 2;

// The current date ('YYYY-MM-DD') and time ('HH:MM') in the Netherlands.
export function amsterdamNow(instant = new Date()) {
  const [day, time] = amsterdam.format(instant).split(' ');
  return { day, time };
}

// The last day ('YYYY-MM-DD') on which an online appointment may take place, counted from `today` ('YYYY-MM-DD').
export function bookingHorizon(today, months = ONLINE_BOOKING_MONTHS) {
  const [year, month, day] = today.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastOfMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastOfMonth));
  return target.toISOString().slice(0, 10);
}
