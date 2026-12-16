// Club-wide court schedule. Hours are in 24h local time.
export const CLUB_HOURS = { open: 8, close: 21 };

export const COURT_RATES = {
  weekday: { day: 1000, evening: 1500 },   // Mon-Fri: $10 until 17:00, $15 after
  weekend: { day: 1500, evening: 2000 }    // Sat-Sun: $15 until 17:00, $20 after
};

export const EVENING_START = 17;

export function formatHour(hour) {
  return `${hour % 12 || 12}:00 ${hour < 12 || hour === 24 ? 'AM' : 'PM'}`;
}

export const isWeekend = (date) => {
  const day = new Date(`${date}T00:00:00`).getDay();
  return day === 0 || day === 6;
};

export function priceForHour(date, hour) {
  if (hour < CLUB_HOURS.open || hour >= CLUB_HOURS.close) return null;
  const rates = isWeekend(date) ? COURT_RATES.weekend : COURT_RATES.weekday;
  return hour < EVENING_START ? rates.day : rates.evening;
}

export function bookingTotal(date, startHour, hours) {
  let total = 0;
  for (let i = 0; i < hours; i++) {
    const price = priceForHour(date, startHour + i);
    if (price === null) return null;
    total += price;
  }
  return total;
}

export const minPriceCents = Math.min(
  COURT_RATES.weekday.day, COURT_RATES.weekday.evening,
  COURT_RATES.weekend.day, COURT_RATES.weekend.evening
);

export const pricingSummary = () => ({
  ...COURT_RATES,
  openHour: CLUB_HOURS.open,
  closeHour: CLUB_HOURS.close,
  eveningStart: EVENING_START,
  minPriceCents
});
