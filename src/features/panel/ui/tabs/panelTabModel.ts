// タブ 1 つの計算（純粋）: 名前や下の行が細いときに、添えたものを外す順と、外すかを決める幅

/** 省いた・外したものの印（タブに付けるクラス。place-short は作業場所のバッジのブランチ名など = PanelTab.css。ほかは丸ごと外す = PanelTabMarks.css） */
export type ShortClass = "place-short" | "marks-short" | "tags-short" | "kept-short" | "prefix-short";

/**
 * 名前の行で外す順。名前を押すものだけを数える: 1 行なら、作業場所のバッジのブランチ名（place = 作業場所のバッジがある）・状態のバッジ・グループと作業場所のバッジ・残す印・番号。
 * 2 行（lines）なら、名前の行で外せるのは番号だけ（ほかは下の行 = tagsRoomSteps）
 */
export const nameRoomSteps = (lines: boolean, place: boolean): readonly ShortClass[] =>
  lines ? ["prefix-short"] : [...(place ? (["place-short"] as const) : []), "marks-short", "tags-short", "kept-short", "prefix-short"];

/**
 * 2 行のタブの下の行で外す順: 作業場所のバッジのブランチ名、グループと作業場所のバッジ（marks = 状態のバッジか残す印がある。なければ、外して空ける相手がいないので省いて出す）。
 * ブランチ名とバッジを別々に測ると、外して見えないバッジを「入る」と測ってしまうので、1 つの順にする
 */
export const tagsRoomSteps = (place: boolean, marks: boolean): readonly ShortClass[] => [...(place ? (["place-short"] as const) : []), ...(marks ? (["tags-short"] as const) : [])];

/** 段階 level で入るかを見る幅: 次に省くのがブランチ名なら、文字がまるごと入る幅（whole）、バッジを丸ごと外すなら、残したいものが読める幅（keep） */
export const roomNeeded = (steps: readonly ShortClass[], level: number, whole: () => number, keep: () => number): number => (steps[level] === "place-short" ? whole() : keep());

/** 測り直すキーの元（幅が変わる中身のすべて） */
export interface RoomKeyParts {
  prefix: string | undefined;
  label: string;
  marksKey: string | undefined;
  groupName: string | undefined;
  tagKey: string | undefined;
  lines: boolean;
  /** 名前を変えている最中か（変え終わると名前のボタンが作り直されるので、新しいボタンを見張り直す） */
  editing: boolean;
}

/** 中身が変わったら測り直すためのキー */
export const roomKeyOf = (p: RoomKeyParts): string => JSON.stringify([p.prefix, p.label, p.marksKey, p.groupName, p.tagKey, p.lines, p.editing]);

/** 下の行で、省いたグループ・作業場所のバッジに残したい幅（px。3 文字ほど。これより細いと何のバッジか読めない） */
const TAG_KEEP_PX = 34;

/** 測った幅（visible = 見えている幅・full = 省かずに要る幅） */
export interface TextRoom {
  visible: number;
  full: number;
}

/**
 * 2 行のタブの下の行で、グループ・作業場所のバッジを読める幅で残すのに要る行の幅（足りていれば、いまの行の幅 = 入る）。
 * line = 行そのもの（はみ出せば full が大きい）・tags = グループ・作業場所のバッジ
 */
export const tagsRoomNeeded = (line: TextRoom, tags: readonly TextRoom[]): number =>
  Math.max(line.visible, line.full) + tags.reduce((lack, t) => lack + Math.max(0, Math.min(TAG_KEEP_PX, t.full) - t.visible), 0);
