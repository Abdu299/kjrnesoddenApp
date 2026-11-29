export const PUSH_TITLE_LIMIT = 80;
export const PUSH_BODY_LIMIT = 400;

export function parseBroadcastTime(day: string, time: string): Date {
  const dateParts = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(day.trim());
  const timeParts = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!dateParts || !timeParts) throw new Error("Bruk datoformat DD.MM.ÅÅÅÅ og klokkeslett TT:MM.");
  const [, dateValue, monthValue, yearValue] = dateParts.map(Number);
  const [, hour, minute] = timeParts.map(Number);
  const date = new Date(yearValue, monthValue - 1, dateValue, hour, minute);
  if (date.getFullYear() !== yearValue || date.getMonth() !== monthValue - 1 ||
      date.getDate() !== dateValue || date.getHours() !== hour || date.getMinutes() !== minute) {
    throw new Error("Velg en gyldig dato og et klokkeslett som finnes i din tidssone.");
  }
  if (date.getTime() <= Date.now()) throw new Error("Velg et tidspunkt frem i tid.");
  return date;
}

export function formatBroadcastTime(date: Date): string {
  return date.toLocaleString("nb-NO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
    timeZoneName: "short",
  });
}
