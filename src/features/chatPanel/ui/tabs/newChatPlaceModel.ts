// 新しいチャットの作業場所の計算（下書きに残す形・画面で選ぶ形・チャットを作る API に渡す形の行き来）
import type { NewChatDraft } from "@/features/composer/ui";
import type { WorkplaceChoice } from "@/foundation/ui/workplace/workplace";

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
