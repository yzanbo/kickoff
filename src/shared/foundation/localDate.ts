// この Mac の暦の日付（YYYY-MM-DD）。利用者にとっての 1 日で数えるもの（確かめる日・消えるまでの日）が使う。文字のまま前後を比べられる

/** この Mac のタイムゾーンの日付（省けば今日） */
export function localDateOf(at = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** この Mac のタイムゾーンの日付と時刻（YYYY-MM-DD HH:MM。コアが文に入れるとき） */
export const localDateTimeOf = (at: Date): string => `${localDateOf(at)} ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;

/** from から to まで何日か（to が前なら負）。時刻の差を割ると、夏時間のある地域や夜中の前後で 1 日ずれるので、日付どうしで引く */
export function daysBetween(from: string, to: string): number {
  const day = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86_400_000;
  };
  return day(to) - day(from);
}
