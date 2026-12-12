// ⌘K のピル（探す対象の付け外し）の計算（純粋）。ピルは 3 つの仲間（名前・画面の中・中の文）に分けて行を変える。
// 覚えるのはピルごとの ON / OFF（pills）で、覚えていないピル（あとから増えた種類）は持ち主が決めた初めの値で足す（覚えた値は変えない）。
// 前の保存（targets）は ON のものだけを覚えていたので、そのころからある 5 つは「targets に入っていなければ OFF」と読み替える

/** ピルの仲間（行の順は一覧の並びと同じ: 名前の行が上・画面の中のもの・中の文が下） */
export const PALETTE_FAMILIES = ["name", "inView", "text"] as const;
export type PaletteFamily = (typeof PALETTE_FAMILIES)[number];
export const PALETTE_FAMILY_LABELS: Record<PaletteFamily, string> = { name: "名前", inView: "画面の中", text: "中の文" };

/** ピルの元（探す対象の ID・仲間・初めの値。並びは探す対象の順） */
export interface PillSource {
  id: string;
  family: PaletteFamily;
  byDefault?: boolean;
}

/** 前の保存（targets）のころからあるピル。targets が空でなければ、この 5 つは targets に入っているかで ON / OFF を読む */
const LEGACY_PILLS: readonly string[] = ["project", "chat", "note", "message", "noteText"];

/** 初めの値で ON のピル（並びは探す対象の順） */
const defaultsOf = (sources: readonly PillSource[]) => sources.filter((s) => s.byDefault).map((s) => s.id);

/**
 * いま ON のピル（探す対象の順）。覚えた値 → 前の保存（そのころからある 5 つだけ）→ 初めの値の順に読む。
 * 1 つも ON がなければ（覚えたピルの持ち主がなくなったなど）初めの値に戻す（1 つは必ず残す）
 */
export function onPills(sources: readonly PillSource[], stored: Readonly<Record<string, boolean>>, legacy: readonly string[]): string[] {
  // 前の保存は、そのころからあるピルを 1 つでも含むときだけ読む（空・知らない ID だけなら初めの値と同じ扱いだった）
  const legacyOn = legacy.some((id) => LEGACY_PILLS.includes(id)) ? new Set(legacy) : null;
  const isOn = (s: PillSource): boolean => {
    const remembered = stored[s.id];
    if (remembered !== undefined) return remembered;
    if (legacyOn && LEGACY_PILLS.includes(s.id)) return legacyOn.has(s.id);
    return s.byDefault ?? false;
  };
  const on = sources.filter(isOn).map((s) => s.id);
  return on.length > 0 ? on : defaultsOf(sources);
}

/** ピルを押したあとに覚える値: いまあるピル全部の ON / OFF（next に入っているかで）。いまはないピルの覚えた値は残す（持ち主が戻ったときに使う） */
export function pillsToStore(sources: readonly PillSource[], stored: Readonly<Record<string, boolean>>, next: readonly string[]): Record<string, boolean> {
  const out: Record<string, boolean> = { ...stored };
  for (const s of sources) out[s.id] = next.includes(s.id);
  return out;
}

/** ピルの行（仲間ごと。ピルのない仲間は行を出さない） */
export function pillRows<S extends PillSource>(sources: readonly S[]): { family: PaletteFamily; sources: S[] }[] {
  return PALETTE_FAMILIES.map((family) => ({ family, sources: sources.filter((s) => s.family === family) })).filter((row) => row.sources.length > 0);
}
