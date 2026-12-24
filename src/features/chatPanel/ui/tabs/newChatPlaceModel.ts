// 新しいチャットの作業場所の計算（下書きに残す形・画面で選ぶ形・チャットを作る API に渡す形の行き来）
import type { NewChatDraft } from "@/features/composer/ui";
import type { GitWorktree } from "@shared/foundation/workplace";
import { unlistedWorktreeName, type WorkplaceChoice } from "@/foundation/ui/workplace/workplace";
import { worktreeLabel } from "@/foundation/ui/workplace/WorktreePicker";

/** 下書きに残した作業場所（どちらもなければ本体） */
export function placeOfDraft({ worktree, newWorktree }: Pick<NewChatDraft, "worktree" | "newWorktree">): WorkplaceChoice {
  if (worktree) return { kind: "existing", path: worktree };
  return newWorktree ? { kind: "new", ...newWorktree } : { kind: "main" };
}

/** 選んだ作業場所を下書きに残す形。2 つの項目は必ず一緒に書く（片方だけ残ると、開き直したときに別の場所になる） */
export const draftPlaceOf = (place: WorkplaceChoice): { worktree: NewChatDraft["worktree"]; newWorktree: NewChatDraft["newWorktree"] } => ({
  worktree: place.kind === "existing" ? place.path : undefined,
  newWorktree: place.kind === "new" ? { branch: place.branch, base: place.base } : undefined,
});

/** チャットを作る API に渡す作業場所（本体なら何も渡さない） */
export function startPlaceOf(place: WorkplaceChoice) {
  if (place.kind === "existing") return { worktree_path: place.path };
  return place.kind === "new" ? { new_worktree_branch: place.branch, new_worktree_base: place.base } : {};
}

/**
 * チップに出す作業場所の種類と名前。選んだワークツリーが手元の一覧にない間（作ったばかりで取り直す前・なくなったかを確かめている間）も、
 * 送る先はそのワークツリーなので「本体」と出さず、フォルダの名前で出す（list = 手元の一覧。本体の中の位置を知るのに使う）
 */
export function placeChipOf(place: WorkplaceChoice, listed: Pick<GitWorktree, "main" | "branch" | "root"> | undefined, list: readonly GitWorktree[]): { kind: "main" | "worktree" | "new"; name: string } {
  if (place.kind === "new") return { kind: "new", name: place.branch };
  const unlisted = place.kind === "existing" ? unlistedWorktreeName(list, place.path) : "";
  return { kind: place.kind === "main" || listed?.main ? "main" : "worktree", name: listed ? worktreeLabel(listed) : unlisted };
}
