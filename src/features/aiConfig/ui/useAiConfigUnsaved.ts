// AI の設定で開いているファイルを、未保存の登録簿に出す hook（⌘⇧S・離れる前の確かめ・アプリの終了が数える）
import type { AiConfigFileContent } from "@shared/aiConfig/types";
import { stampOf } from "@shared/foundation/leave";
import { useUnsavedEntry } from "@/foundation/ui/document/useUnsavedEntry";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";

interface Options {
  projectId: number;
  worktree: string | null;
  surface: string;
  file: AiConfigFileContent | null;
  dirty: boolean;
  /** 描き直しを待たない、いまの保存の元と書いている文 */
  current(): { file: AiConfigFileContent | null; draft: string; dirty: boolean };
  save(): Promise<boolean>;
  /** 保存の元と書いている文を入れ直す */
  settleAt(file: AiConfigFileContent, draft: string): void;
  /** 書いたものを捨てた・戻したので、編集の部品を作り直す */
  onDiscarded(): void;
}

export function useAiConfigUnsaved({ projectId, worktree, surface, file, dirty, current, save, settleAt, onDiscarded }: Options): void {
  useUnsavedEntry(() => {
    if (!file || file.read_only) return null;
    const root = file.scope === "project" ? workplaceKey({ projectId, worktree }) : null;
    return {
      key: `aiconfig:${projectId}:${file.path}`,
      surface,
      title: file.display_path,
      dirty: () => current().dirty,
      save: async () => ((await save()) ? { ok: true, hash: current().file?.hash ?? null } : { ok: false }),
      discard: () => {
        const { file: open, draft } = current();
        if (!open) return;
        settleAt(open, open.content);
        onDiscarded();
        return () => {
          settleAt(open, draft);
          onDiscarded();
        };
      },
      settle: (hash) => {
        const { file: open, draft } = current();
        if (open) settleAt({ ...open, content: draft, hash }, draft);
      },
      stamp: () => stampOf(current().draft),
      step: "body",
      exit: "ask",
      kept: () => false,
      ...(root ? { file: { root, path: file.path } } : {}),
    };
  }, dirty);
}
