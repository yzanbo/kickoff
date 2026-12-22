// AI の設定で開いているファイルを、未保存の登録簿に出す hook（⌘⇧S・離れる前の確かめ・アプリの終了が数える）
import { useEffect, useEffectEvent } from "react";
import type { AiConfigFileContent } from "@shared/aiConfig/types";
import { stampOf } from "@shared/foundation/leave";
import { notifyUnsavedChange, registerUnsaved } from "@/foundation/ui/document/unsaved";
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
  const now = useEffectEvent(current);
  const saveNow = useEffectEvent(save);
  const settle = useEffectEvent((hash: string) => {
    const { file: open, draft } = current();
    if (open) settleAt({ ...open, content: draft, hash }, draft);
  });
  const discard = useEffectEvent(() => {
    const { file: open, draft } = current();
    if (!open) return;
    settleAt(open, open.content);
    onDiscarded();
    return () => {
      settleAt(open, draft);
      onDiscarded();
    };
  });
  useEffect(() => {
    if (!file || file.read_only) return;
    const root = file.scope === "project" ? workplaceKey({ projectId, worktree }) : null;
    return registerUnsaved({
      key: `aiconfig:${projectId}:${file.path}`,
      surface,
      title: file.display_path,
      dirty: () => now().dirty,
      save: async () => ((await saveNow()) ? { ok: true, hash: now().file?.hash ?? null } : { ok: false }),
      discard: () => discard(),
      settle: (hash) => settle(hash),
      stamp: () => stampOf(now().draft),
      step: "body",
      exit: "ask",
      kept: () => false,
      ...(root ? { file: { root, path: file.path } } : {}),
    });
  }, [file, projectId, surface, worktree]);
  useEffect(() => notifyUnsavedChange(), [dirty]);
}
