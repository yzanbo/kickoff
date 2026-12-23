import "./WorktreePicker.css";
import { GitBranch } from "lucide-react";
import { useEffect } from "react";
import type { GitWorktree } from "@shared/foundation/workplace";
import { cx } from "@/foundation/ui/lib/cx";
import { baseName } from "@/foundation/ui/lib/format";
import { useWorktrees, worktreesStore } from "./worktreesStore";
import { pickerOptionsOf } from "./workplace";
import { useWorkplaceNotes } from "./workplaceDecor";

/** ワークツリーの短い名前（ブランチ名。なければフォルダ名） */
export const worktreeLabel = (w: Pick<GitWorktree, "branch" | "root">) => w.branch ?? baseName(w.root);

/**
 * ファイルの画面で見る作業場所（本体・ワークツリー）を選ぶ。ワークツリーが本体だけなら出さない。
 * 選んでいたワークツリーがなくなったときに本体へ戻すのは、プロジェクトの画面を描く前（projects の ProjectViewHost）。PR がマージされた・閉じられたワークツリーは、選択肢の名前に（マージ済み）などを添える（作業場所の飾りの note）
 * （チャットのないワークツリーでも気づけるように。選ぶと右の WorktreeBar に PR の状態と「片付ける」が出る）
 */
export function WorktreePicker({
  projectId,
  value,
  onChange,
  version,
}: {
  projectId: number;
  value?: string;
  onChange: (worktree: string | undefined) => void;
  version: number;
}) {
  // プロジェクトで共通の一覧（変更の一覧を取り直したら、古くなっていれば取り直す）
  const worktrees = useWorktrees(projectId);
  const options = worktrees && pickerOptionsOf(worktrees, value ?? null);
  const noteOf = useWorkplaceNotes();
  useEffect(() => worktreesStore.ensure(projectId), [projectId, version]);
  if (!options || options.length <= 1) return null;
  return (
    <label className={cx("new-chat-group pill worktree-picker", value && "has-group")} title="作業場所（ワークツリー）を選ぶ">
      <GitBranch size={12} aria-hidden />
      <select className="pill-select" aria-label="作業場所" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
        {options.map(({ path, name }) => {
          const note = path === null ? null : noteOf(path);
          return (
            <option key={path ?? ""} value={path ?? ""}>
              {path === null ? `本体（${name}）` : name}
              {note ? `（${note}）` : ""}
            </option>
          );
        })}
      </select>
    </label>
  );
}
