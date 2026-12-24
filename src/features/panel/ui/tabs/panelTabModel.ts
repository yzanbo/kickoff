// タブ 1 つの計算（純粋）: 名前や下の行が細いときに、添えたものを外す順と、外すかを決める幅

/** 外したものの印（タブに付けるクラス。隠すのは PanelTabMarks.css） */
type ShortClass = "marks-short" | "tags-short" | "kept-short" | "prefix-short";

/**
 * 名前が細りすぎるときに外す順。名前を押すものだけを数える: 1 行なら、状態のバッジ・グループと作業場所のバッジ・残す印・番号。
 * 2 行（lines）なら、名前の行で外せるのは番号だけ（ほかは下の行。下の行が細いときは tagsRoomNeeded で測る）
 */
export const nameRoomSteps = (lines: boolean): readonly ShortClass[] => (lines ? ["prefix-short"] : ["marks-short", "tags-short", "kept-short", "prefix-short"]);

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
