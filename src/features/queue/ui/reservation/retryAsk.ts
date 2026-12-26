// ［やり直す］で直す所を聞くダイアログ: 失敗の理由に合わせて、ブランチの名前と元・変更を持っていくか・移す先のどれかだけを聞く
import { isUsableWorktree } from "@shared/foundation/workplace";
import type { ReservedRow, ReserveMoveBody, ReserveTarget } from "@shared/chat/reservation";
import { confirm } from "@/foundation/ui/kit/ask";
import { askNewWorktree } from "@/foundation/ui/workplace/newWorktreeAsk";
import { WORKPLACE_SHORT_LABELS } from "@/foundation/ui/workplace/workplace";
import { worktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import { worktreeLabel } from "@/foundation/ui/workplace/WorktreePicker";
import { retryBody, targetOf } from "./reservationModel";

const CONFIRM = "やり直す";
/** 本体を選ぶ値（ワークツリーはフォルダのパスなので、ぶつからない） */
const MAIN = "main";

/** 直した移す先を聞く（やめたら null。直す所がなければ聞かずに undefined = 同じ内容でやり直す） */
export async function askRetry(projectId: number, { move }: ReservedRow): Promise<ReserveMoveBody | null | undefined> {
  const { fix, carry, from, error, to } = move;
  if (fix === null) return undefined;
  if (fix === "carry") {
    const target = targetOf(move);
    if (!target) return undefined;
    const picked = await confirm({ title: "変更を持っていけませんでした", message: error ?? undefined, confirmLabel: CONFIRM, checks: [{ label: "コミットしていない変更も持っていく", initial: false }] });
    return picked && retryBody(target, picked.checked[0] ?? false);
  }
  if (fix === "name") {
    const made = await askNewWorktree(projectId, { from, initial: to.branch ?? undefined, initialBase: to.base?.kind === "checkout" ? null : to.base, onExisting: move.new_chat ? "checkout" : "refuse" });
    return made && retryBody({ kind: "new", ...made }, carry);
  }
  const target = await askPlace(projectId, from, error);
  return target && retryBody(target, carry);
}

/** 移す先を選び直す（一覧にない = 消えたものは出ない。いまの作業場所は選べない） */
async function askPlace(projectId: number, from: string | null, error: string | null): Promise<ReserveTarget | null> {
  const places = (await worktreeSource().list(projectId)).filter((w) => (w.main ? from !== null : w.path !== from && isUsableWorktree(w)));
  if (places.length === 0) {
    const made = await askNewWorktree(projectId, { from, onExisting: "refuse" });
    return made && { kind: "new", ...made };
  }
  const options = places.map((w) => ({ value: w.main ? MAIN : w.path, label: w.main ? WORKPLACE_SHORT_LABELS.main : worktreeLabel(w) }));
  const picked = await confirm({ title: "移す先を選び直しますか？", message: error ?? undefined, confirmLabel: CONFIRM, select: { label: "移す先", options, initial: options[0].value } });
  return picked && (picked.selected === MAIN ? { kind: "main" } : { kind: "existing", path: picked.selected });
}
