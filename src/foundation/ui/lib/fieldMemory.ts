// 書く欄から離れて戻ったときのピントとキャレットの覚え（純粋。DOM は hooks/useFieldMemory.ts）。
// 覚えるのは「離れる瞬間（欄が外れる・隠れる）にその欄にピントがあったか」とそのときの選択範囲だけで、画面を開いている間だけ持つ（保存しない）

/** 覚える選択範囲（キャレットは start === end）と、欄の中のスクロール位置 */
export interface FieldSelection {
  start: number;
  end: number;
  direction: "forward" | "backward" | "none";
  scrollTop: number;
}

/** 欄の見張りの状態: none = ピントがない / focused = ピントがある / pending = 欄と同じ画面の外（タブの列・サイドバーなど）を押してピントが外れた（このあと欄が隠れれば離れた） */
export type FieldFocusState = "none" | "focused" | "pending";

/** 欄と同じ画面の入れ物（パネルのタブのページ・プロジェクトの中央の画面）に付ける印。欄からピントが外れた先がこの中なら、ふつうにピントを移しただけとみなす */
export const FIELD_SCOPE_ATTR = "data-field-scope";
/** 画面の入れ物の要素に広げて付ける props */
export const fieldScopeProps = { [FIELD_SCOPE_ATTR]: "" } as const;

/**
 * ピントが外れた先（押した要素・ピントの移り先）が、欄と同じ画面の入れ物の中か。
 * inside = 同じ画面の中 / outside = 画面の外（タブの列・サイドバー・プロジェクトの切り替え）/ unknown = 押していないのに外れた（先が分からない）
 */
export type BlurCause = "inside" | "outside" | "unknown";

/**
 * 欄からピントが外れたときの扱い（時間で待たず、外れた先で決める）。
 * keep = ウィンドウごと後ろに回った（ほかのアプリが前。戻れば欄にピントが戻るので、ピントがあるまま）/ leave = もう欄が隠れている（離れた）/
 * none = ほかの書く欄へ移った・同じ画面の中を押した・先が分からない（ふつうにピントを移した。忘れる）/
 * pending = 画面の外を押した（そのあと欄が外れる・隠れれば離れた。読み込みを待つ画面でも、欄が見えている間は待つ）
 */
export function blurOutcome({ windowFocused, shown, toField, cause }: { windowFocused: boolean; shown: boolean; toField: boolean; cause: BlurCause }): "keep" | "leave" | "none" | "pending" {
  if (!windowFocused) return "keep";
  if (!shown) return "leave";
  if (toField) return "none";
  return cause === "outside" ? "pending" : "none";
}

/** 押した要素・ピントの移り先が、欄の画面の入れ物（なければ画面全体 = いつも中）の中か */
export function causeOf(scope: { contains(node: Node): boolean } | null, target: Node | null): BlurCause {
  if (!target) return "unknown";
  if (!scope) return "inside";
  return scope.contains(target) ? "inside" : "outside";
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
