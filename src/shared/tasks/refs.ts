// タスクの参考資料の先（target）の書き方（コア・画面で同じ）。同じプロジェクトのタスクは番号（「63」）、ほかのプロジェクト（共通を含む）のタスクは
// 「<プロジェクト ID>:<番号>」（「5:63」）。プロジェクト ID はこの Mac の DB の中だけの値なので、控えから別の DB へ戻すと違うプロジェクトを指すことがある
// （チャットの先のチャットの ID と同じ）。番号付きのタスクはプロジェクトの間で移さないので、参考資料を持つタスクのプロジェクトは変わらない

/** タスクの参考資料の先（projectId: ほかのプロジェクトならその ID、同じプロジェクトなら null） */
export interface TaskRefTarget {
  projectId: number | null;
  number: number;
}

/** 数字だけで書いた 1 以上の整数なら数（タスクの番号。「0063」も 63。符号・小数・空白は読まない） */
export function positiveNumberOf(text: string): number | null {
  const n = Number(text);
  return /^\d+$/.test(text) && Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** 数として読める 1 以上の整数なら数（チャットの ID。読み方は Number と同じで、前後の空白・「5.0」も読む） */
export function positiveIdOf(text: string): number | null {
  const n = Number(text);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** 先を読む（形が合わなければ null） */
export function parseTaskRefTarget(target: string): TaskRefTarget | null {
  const m = /^(?:(\d+):)?(\d+)$/.exec(target.trim());
  if (!m) return null;
  const number = positiveNumberOf(m[2]);
  const projectId = m[1] === undefined ? null : positiveNumberOf(m[1]);
  return number === null || (m[1] !== undefined && projectId === null) ? null : { projectId, number };
}

/** 先を書く（own = 参考資料を持つタスクのプロジェクト。同じプロジェクトなら番号だけ） */
export const taskRefTarget = (projectId: number, number: number, own: number): string => (projectId === own ? String(number) : `${projectId}:${number}`);
