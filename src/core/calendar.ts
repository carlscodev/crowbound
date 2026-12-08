/**
 * 100% Original Invented Calendar for Valdecuervo (Era del Cuervo):
 * - 7 invented weekdays (no real-world day names)
 * - 12 invented months (12 days/month = 144 days per year, 3 months per season)
 * - 24-hour clock (HH:MM) synced to dayTime (0..1)
 */
export const VALDECUERVO_WEEKDAYS = [
  'Albaluz',
  'Brizar',
  'Cuervía',
  'Dornal',
  'Erial',
  'Forjal',
  'Solstio',
] as const;

export const VALDECUERVO_MONTHS = [
  'Brumario', // Primavera 1
  'Brotal',   // Primavera 2
  'Floren',   // Primavera 3
  'Helior',   // Verano 1
  'Ardor',    // Verano 2
  'Dorado',   // Verano 3
  'Miesal',   // Otoño 1
  'Ocren',    // Otoño 2
  'Nieblor',  // Otoño 3
  'Escarchal',// Invierno 1
  'Velo',     // Invierno 2
  'Cénit',    // Invierno 3
] as const;

export const DAYS_PER_MONTH = 12;
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR; // 144 days/year

export interface ValdecuervoCalendarDate {
  year: number;
  monthIndex: number; // 0..11
  monthName: string;
  dayOfMonth: number; // 1..12
  weekdayIndex: number; // 0..6
  weekdayName: string;
  seasonIndex: number; // 0..3
  hour: number; // 0..23
  minute: number; // 0..59
  clockText: string; // HH:MM
  shortLabel: string; // "Albaluz · 1 Brotal · A1"
  fullLabel: string; // "Albaluz, 1 de Brotal · Año 1 · 08:10"
}

export function computeValdecuervoDate(dayNumber: number, dayTime: number): ValdecuervoCalendarDate {
  const zeroDay = Math.max(0, Math.floor(dayNumber) - 1);
  const year = Math.floor(zeroDay / DAYS_PER_YEAR) + 1;
  const dayOfYear = zeroDay % DAYS_PER_YEAR;
  const monthIndex = Math.floor(dayOfYear / DAYS_PER_MONTH) % MONTHS_PER_YEAR;
  const dayOfMonth = (dayOfYear % DAYS_PER_MONTH) + 1;
  const weekdayIndex = zeroDay % VALDECUERVO_WEEKDAYS.length;
  const seasonIndex = Math.floor(monthIndex / 3) % 4;

  const normTime = ((dayTime % 1) + 1) % 1;
  const totalMins = Math.floor(normTime * 24 * 60);
  const hour = Math.floor(totalMins / 60) % 24;
  const minute = Math.floor((totalMins % 60) / 5) * 5;
  const clockText = `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;

  const weekdayName = VALDECUERVO_WEEKDAYS[weekdayIndex] ?? 'Albaluz';
  const monthName = VALDECUERVO_MONTHS[monthIndex] ?? 'Brumario';

  return {
    year,
    monthIndex,
    monthName,
    dayOfMonth,
    weekdayIndex,
    weekdayName,
    seasonIndex,
    hour,
    minute,
    clockText,
    shortLabel: `${weekdayName} · ${dayOfMonth} ${monthName} · A${year}`,
    fullLabel: `${weekdayName}, ${dayOfMonth} de ${monthName} · Año ${year} · ${clockText}`,
  };
}
