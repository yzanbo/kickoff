// 書く欄から離れて戻ったときのピントとキャレットの覚え（純粋。DOM は hooks/useFieldMemory.ts）。
// 覚えるのは「離れる瞬間（欄が外れる・隠れる）にその欄にピントがあったか」とそのときの選択範囲だけで、画面を開いている間だけ持つ（保存しない）

/** 覚える選択範囲（キャレットは start === end）と、欄の中のスクロール位置 */
export interface FieldSelection {
  start: number;
  end: number;
  direction: "forward" | "backward" | "none";
  scrollTop: number;
}

/** 欄の見張りの状態: none = ピントがない / focused = ピントがある / pending = ピントが外れたが、離れるためか（タブのボタンを押した）まだ分からない */
export type FieldFocusState = "none" | "focused" | "pending";

/**
 * 欄からピントが外れたときの扱い。
 * keep = 窓ごと後ろに回った（ほかのアプリが前。戻れば欄にピントが戻るので、ピントがあるまま）/ leave = もう欄が隠れている（離れた）/
 * none = ほかの書く欄へ移った（ふつうにピントを移した）/ wait = ボタンなどを押した（そのあと欄が隠れれば離れた、見えたままなら忘れる）
 */
export function blurOutcome({ windowFocused, shown, toField }: { windowFocused: boolean; shown: boolean; toField: boolean }): "keep" | "leave" | "none" | "wait" {
  if (!windowFocused) return "keep";
  if (!shown) return "leave";
  return toField ? "none" : "wait";
}

/** ピントが外れたあと、押す・打つ操作が終わったときの扱い（欄が外れた・隠れたなら離れた、見えたままなら忘れる） */
export function settleOutcome({ state, connected, shown }: { state: FieldFocusState; connected: boolean; shown: boolean }): "leave" | "none" | "same" {
  if (state !== "pending") return "same";
  return connected && shown ? "none" : "leave";
}

/** 戻す選択範囲を、いまの文の長さに収める（離れている間に別ウィンドウで書き換わったときなど） */
export function clampSelection(sel: FieldSelection, length: number): FieldSelection {
  const start = Math.min(Math.max(sel.start, 0), length);
  const end = Math.min(Math.max(sel.end, start), length);
  return { ...sel, start, end };
}

/** 欄の鍵ごとの覚え（離れたときに remember、戻ったときに take。戻した欄は次にピントが外れるまで restored） */
export function createFieldMemory() {
  const saved = new Map<string, FieldSelection>();
  const restored = new Set<string>();
  return {
    remember: (key: string, sel: FieldSelection) => void saved.set(key, sel),
    /** 戻す選択範囲を取り出す（なければ undefined = 離れるときにピントがなかった。取り出したら覚えは消える） */
    take(key: string): FieldSelection | undefined {
      const sel = saved.get(key);
      if (!sel) return undefined;
      saved.delete(key);
      restored.add(key);
      return sel;
    },
    /** 覚えているか（取り出さない） */
    has: (key: string) => saved.has(key),
    /** 覚えから戻したばかりか（初めにピントを置く既存の動きが、戻したキャレットを上書きしないように） */
    wasRestored: (key: string) => restored.has(key),
    /** 戻した欄からピントが外れた・欄が外れた */
    settle: (key: string) => void restored.delete(key),
  };
}
