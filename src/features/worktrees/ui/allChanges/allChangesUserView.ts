// 全変更の画面を AI の get_user_view に説明する（userView の userViewAllViews に出す）: 右に開いている作業場所の変更（右サイドバーの「変更」と同じ形）
import type { UserViewTab } from "@shared/userView/types";
import { readSetting } from "@/foundation/ui/storage";
import type { UserViewAllViewDescriber } from "@/features/userView/ui";
import { storage } from "@/features/worktrees/ui/storage";
import { parseAllChangesSelected } from "./allChangesModel";

/** 説明（開いていなければ null = 一覧） */
export function describeAllChanges(): UserViewTab | null {
  const s = parseAllChangesSelected(readSetting(storage.settings.allSelected));
  return s ? { kind: "changes", worktree: s.worktree, focus: null, project_id: s.projectId } : null;
}

export const allChangesUserView: UserViewAllViewDescriber = { id: "changes", describe: describeAllChanges };
