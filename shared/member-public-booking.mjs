export const PUBLIC_BOOKING_FORMATS = Object.freeze({
  dining: 'ร่วมมื้ออาหาร',
  event: 'ร่วมอีเวนต์',
  party: 'ร่วมงานปาร์ตี้',
  travel: 'ร่วมเดินทาง',
  guest_care: 'ดูแลแขก',
  social_appearance: 'ร่วมงานสังคม',
  brand_guest: 'แขกรับเชิญของแบรนด์',
  city_companion: 'เพื่อนเที่ยวในเมือง',
  other: 'อื่น ๆ',
});

export const PUBLIC_BOOKING_MINIMUM_BUDGET = 5000;

function validBookingDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * The signed request carries every field from the member booking form. Legacy records may
 * contain only the original pricing fields; their missing schedule stays missing.
 */
export function readPublicBookingDetails(input, { requireSchedule = false } = {}) {
  const { public_format, duration_minutes, budget_thb } = input;
  if (![public_format, duration_minutes, budget_thb].some(value => value !== undefined)) return {};
  if ((input.scope || 'public') !== 'public' ||
      typeof public_format !== 'string' || !Object.hasOwn(PUBLIC_BOOKING_FORMATS, public_format) ||
      !Number.isSafeInteger(duration_minutes) || duration_minutes <= 0 ||
      !Number.isSafeInteger(budget_thb) || budget_thb < PUBLIC_BOOKING_MINIMUM_BUDGET) return null;
  const details = { public_format, duration_minutes, budget_thb };
  const hasSchedule = ['date', 'time', 'area', 'note'].some(key => input[key] !== undefined);
  if (requireSchedule || hasSchedule) {
    const note = input.note == null ? '' : input.note;
    if (!validBookingDate(input.date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time || '') ||
        typeof input.area !== 'string' || !input.area.trim() || input.area.length > 120 ||
        typeof note !== 'string' || note.length > 700) return null;
    Object.assign(details, { date: input.date, time: input.time, area: input.area.trim(), note });
  }
  return details;
}

export function isSupportedPublicBookingLocationAndDuration(input) {
  const area = typeof input.area === 'string' ? input.area.trim().toLowerCase() : '';
  return ['bangkok', 'bkk', 'กรุงเทพมหานคร', 'กรุงเทพฯ', 'กรุงเทพ', 'กทม', 'กทม.'].includes(area) &&
    Number.isSafeInteger(input.duration_minutes) && input.duration_minutes >= 180 && input.duration_minutes <= 300;
}
