import "./dragGhost.css";
import { createPortal } from "react-dom";
import { Ban, Info } from "lucide-react";
import { createCell, useCell } from "@/foundation/ui/store";

/**
 * ドラッグ中に、落とせない理由（作業中のチャットはほかのプロジェクトへ移せない、など）か、落とせるときの知らせ（運んだうちの何件は扱わない、など）を
 * カーソルの横に出す表示。
 * 落とせない落とし先の dragover で showDropHint を呼び続ける（dragover はカーソルを止めていても続けて届く）。
 * 呼ばれなくなって少したつと消えるので、落とし先から出た・落とした・やめたときに消す処理は要らない
 */
/** blocked = 落とせない理由（赤）/ note = 落とせるときの知らせ */
type HintTone = "blocked" | "note";

interface Hint {
  text: string;
  tone: HintTone;
  x: number;
  y: number;
}

const hint = createCell<Hint | null>(null, { equals: (a, b) => a === b || (a !== null && b !== null && a.text === b.text && a.tone === b.tone && a.x === b.x && a.y === b.y) });
let timer: ReturnType<typeof setTimeout> | undefined;

/** 落とせない理由（tone が note なら落とせるときの知らせ）を、カーソルの位置（clientX / clientY）の横に出す */
export function showDropHint(text: string, x: number, y: number, tone: HintTone = "blocked") {
  hint.set({ text, tone, x, y });
  clearTimeout(timer);
  timer = setTimeout(() => hint.set(null), 200);
}

/** 理由の表示を描く所（App に 1 つ置く） */
export function DropHintHost() {
  const current = useCell(hint);
  if (!current) return null;
  return createPortal(
    <div className={current.tone === "note" ? "drop-blocked-hint note" : "drop-blocked-hint"} role="status" style={{ left: current.x + 14, top: current.y + 16 }}>
      {current.tone === "note" ? <Info size={12} aria-hidden /> : <Ban size={12} aria-hidden />} {current.text}
    </div>,
    document.body,
  );
}
