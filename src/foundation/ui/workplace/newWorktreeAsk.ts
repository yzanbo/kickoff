// 新しいワークツリーのブランチの名前と元を聞くダイアログ（ワークツリーを作る入口で共通）
import { errorMessage } from "@shared/foundation/errors";
import { baseRefName, isLocalRef, unusedBranch, type NewWorktree, type WorktreeBaseChoices, type WorktreeStart } from "@shared/foundation/worktreeBase";
import { alert, prompt } from "@/foundation/ui/kit/ask";
import { baseFieldStateOf, baseOptionsOf, baseValueOf, chosenBase, type OnExistingBranch } from "./baseFieldModel";
import { worktreeSource } from "./worktreesStore";

interface NewWorktreeAsk {
  /** はじめの元にするブランチの作業場所（null は本体） */
  from: string | null;
  /** 初めに入れておくブランチの名前（手元のブランチにもうあれば、番号を付けて空いている名前にする） */
  initial?: string;
  /** 初めに選んでおく元（前に選んだものを直すとき。一覧になければ、いつもの元） */
  initialBase?: WorktreeStart | null;
  onExisting: OnExistingBranch;
}

/**
 * ブランチの名前と、何から作るか（元）を聞く。やめた・元の一覧を読めなかったら null（答えの base が null なのは、まだコミットがなく元を選べないときだけ）。
 * 一覧は開く前に読む（開いてから届くと、選んだつもりの元が入れ替わる）。読めなければ、違う元で作らないように開かずに知らせる。
 * やりたいことを書いて「AI で提案」を押すと、ブランチ名の案を AI に作ってもらえる
 */
export async function askNewWorktree(projectId: number, { from, initial, initialBase, onExisting }: NewWorktreeAsk): Promise<NewWorktree | null> {
  let choices: WorktreeBaseChoices;
  try {
    choices = await worktreeSource().bases(projectId, from);
  } catch (e) {
    await alert("元のブランチの一覧を読めませんでした", errorMessage(e));
    return null;
  }
  const options = baseOptionsOf(choices);
  const start = [initialBase, choices.initial].flatMap((b) => (b ? [baseValueOf(b)] : [])).find((value) => options.some((o) => o.value === value));
  const answer = await prompt({
    title: "新しいワークツリーで始める",
    // 残っている古いブランチと同じ名前だと、気づかずに決めたときに、そのブランチを取り出して始まる
    initial: initial && unusedBranch(initial, choices.refs.filter(isLocalRef).map(baseRefName)),
    message: "選んだ元から新しいブランチを作り、別のフォルダで作業します。ほかのチャットと並行して進めても、ファイルがぶつかりません（本体の node_modules も写すので、すぐ動かせます）。",
    label: "ブランチの名前",
    placeholder: "例: feature/login",
    confirmLabel: "決める",
    assist: {
      label: "ワークツリーでやりたいこと（AI がブランチ名を提案します）",
      placeholder: "例: ログイン画面を作り、セッションが切れたらログインに戻す",
      buttonLabel: "AI で提案",
      suggest: (summary) => worktreeSource().suggestBranches(projectId, summary),
    },
    ...(options.length > 0 && {
      select: {
        label: "元のブランチ",
        options,
        initial: start ?? options[0].value,
        stateFor: (name) => baseFieldStateOf(name, choices, onExisting),
      },
    }),
  });
  return answer && { branch: answer.value, base: chosenBase(answer.value, choices.refs, answer.selected) };
}
