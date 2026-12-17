// タスクの一覧で、目立たせる行（灰色の行）が隠れているときに見えるところまでスクロールする計算。
// きっかけは、目立たせる行が増えた・新しい選択が届いた・一覧が見えるようになった。待つ間に重なったきっかけは 1 つにまとめ、行き先は動かす直前に決める

/** スクロールのきっかけ（待つ間に重なった分をまとめたもの） */
export interface ScrollJob {
  /** 増えた目立たせる番号 */
  increased: readonly number[];
  /** 新しい選択（1 件の画面の自動切り替えと同じ useChatSelection）が届いた */
  selected: boolean;
  /** 一覧が見えるようになった（描いた・閉じていたツールパネルを開いた・1 件の画面から戻った） */
  shown: boolean;
}

/** 行と見えている範囲の端のすき間（px） */
const REVEAL_MARGIN_PX = 4;

/** きっかけを重ねる（待っているものがなければ新しく作る） */
export function mergeScrollJob(job: ScrollJob | null, add: Partial<ScrollJob>): ScrollJob {
  const base = job ?? { increased: [], selected: false, shown: false };
  const added = (add.increased ?? []).filter((n) => !base.increased.includes(n));
  return {
    increased: added.length > 0 ? [...base.increased, ...added] : base.increased,
    selected: base.selected || add.selected === true,
    shown: base.shown || add.shown === true,
  };
}

/** 前になかった番号（並びは next の順。減っただけなら空） */
export function increasedNumbers(prev: readonly number[], next: readonly number[]): number[] {
  return next.filter((n) => !prev.includes(n));
}

/**
 * 行き先のタスクの番号（null = 動かさない）。highlighted は見えているチャットの並び（中央のチャットのタスクが先）、
 * selected は最後に選び直したチャットのタスク（この一覧のタスクでなければ null）。
 * 選び直したチャットのタスクは、新しい選択・見えるようになった・増えた中にある、のどれかのときに選ぶ（親の見えていない子チャットを開くと、
 * 親と子が同時に増え、選択が後から届く）。ほかは増えた中の先頭（中央のチャットのタスクを先に）、見えるようになっただけなら目立たせる行の先頭。
 * 新しい選択だけで、選んだチャットのタスクがこの一覧で目立っていなければ動かさない
 */
export function scrollTargetOf(job: ScrollJob, highlighted: readonly number[], selected: number | null): number | null {
  if (selected !== null && highlighted.includes(selected) && (job.selected || job.shown || job.increased.includes(selected))) return selected;
  return highlighted.find((n) => job.increased.includes(n)) ?? (job.shown ? (highlighted[0] ?? null) : null);
}

/**
 * 行き先が決まらない（null）とき、もう待たなくてよいか。見えているチャットをすべて読めていて、選択がない・選択が見えているチャットなら、
 * 待っても行き先は決まらない（あとで灰色の行が増えた・新しい選択が届いたら、そのきっかけで動かし直す）。
 * 読めていないチャット（一覧にないアーカイブ済みを取っている間）と、まだ見えていないチャットの選択（右の欄が先に変わり、中央の URL が後から変わるときなど）は、
 * 届けば行き先が決まることがあるので待つ
 */
export function nothingToWaitFor(visible: readonly number[], loaded: readonly number[], selectedChatId: number | null): boolean {
  return visible.every((id) => loaded.includes(id)) && (selectedChatId === null || visible.includes(selectedChatId));
}

/** スクロールする箱の見えている範囲（画面の座標の上下）と、いまの scrollTop */
export interface ScrollView {
  top: number;
  bottom: number;
  scrollTop: number;
}

/**
 * 行がすべて見えるところまでの scrollTop（すでにすべて見えていれば null = 動かさない）。
 * 上に隠れていれば行の上を、下に隠れていれば行の下を、すき間だけ離して見えている範囲の端に合わせる（行が範囲より高ければ行の上）
 */
export function scrollTopToReveal(view: ScrollView, row: { top: number; bottom: number }, margin = REVEAL_MARGIN_PX): number | null {
  if (row.top >= view.top && row.bottom <= view.bottom) return null;
  const tooTall = row.bottom - row.top > view.bottom - view.top - margin * 2;
  if (row.top < view.top || tooTall) return Math.max(0, view.scrollTop + row.top - view.top - margin);
  return view.scrollTop + row.bottom - view.bottom + margin;
}
