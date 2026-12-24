import { open } from "@/foundation/ui/navigation/open";
import { alert, choose, confirm, prompt } from "@/foundation/ui/kit/ask";
import type { BranchActions } from "./useBranchActions";
import { fileList } from "./branchActionUi";
import type { GitLogController } from "./useGitLog";

/**
 * 退避（git stash）の操作（履歴のボタンの行の「退避」・左の一覧の退避の行の右クリック・Git の操作のポップオーバー）。
 * 送り方・実行中の名前（表 BRANCH_ACTION_UI）・失敗の知らせはブランチの操作と同じ（BranchActions の run）。
 * 戻した変更が作業中の変更とぶつかったら、変更の画面で直すよう知らせる（マージとちがい途中の操作にはならないので「取りやめる」はない。pop でも退避は残る）
 */
export function useStashActions(projectId: number, branch: BranchActions, log: GitLogController) {
  const stashes = log.refs?.stashes ?? [];

  /** 戻したときに衝突したら、変更の画面で直すか選んでもらう */
  const onConflicts = async (conflicts: string[]) => {
    const picked = await choose({
      title: `退避を戻したら衝突しました（${conflicts.length} 件）`,
      message: `${fileList(conflicts)}\n\nツールパネルの変更で衝突したところを直してから、解決済みにしてください。退避は消さずに残してあります。`,
      choices: [
        { value: "later", label: "あとで" },
        { value: "resolve", label: "変更で解決する", primary: true },
      ],
    }).then((r) => r?.value ?? null);
    if (picked === "resolve") open({ kind: "projectView", projectId, view: "changes" });
  };

  /** 退避の表示名（メッセージ。もう一覧になければ短い番号） */
  const labelOf = (hash: string) => stashes.find((s) => s.hash === hash)?.message ?? hash.slice(0, 7);

  return {
    stashes,
    /** 作業中の変更を退避する（メッセージと、未追跡のファイルも含めるかを聞く） */
    save: async () => {
      const picked = await prompt({
        title: "変更を退避",
        message: "コミットしていない変更をしまい、作業場所を最後のコミットの状態に戻します。あとで「戻す」で取り出せます。",
        label: "メッセージ（省略できます）",
        placeholder: "例: ログイン画面の途中",
        confirmLabel: "退避",
        optional: true,
        checks: [{ label: "未追跡のファイルも退避する", initial: true }],
      }).then((r) => r && { value: r.value, checked: r.checked[0] });
      if (picked) await branch.run({ action: "stash_save", message: picked.value || null, include_untracked: picked.checked });
    },
    /** 退避を戻して消す（ぶつかったら残す） */
    pop: async (hash: string) => {
      if (await confirm({ title: `退避「${labelOf(hash)}」を戻す`, message: "作業場所に戻して、退避の一覧から消します。", confirmLabel: "戻す" })) {
        await branch.run({ action: "stash_pop", hash }, onConflicts);
      }
    },
    /** 退避を戻す（一覧には残す） */
    apply: (hash: string) => branch.run({ action: "stash_apply", hash }, onConflicts),
    /** 退避を消す（確かめる） */
    drop: async (hash: string) => {
      if (await confirm({ title: `退避「${labelOf(hash)}」を削除`, message: "退避した変更を捨てます。元に戻せません。", confirmLabel: "削除", danger: true })) {
        await branch.run({ action: "stash_drop", hash });
      }
    },
    /** 退避がないときの知らせ（履歴のボタンの行の ▾ から最新を選んだが、ひとつもないとき） */
    none: () => alert("退避はありません", "「退避」でコミットしていない変更をしまえます。"),
  };
}

export type StashActions = ReturnType<typeof useStashActions>;
