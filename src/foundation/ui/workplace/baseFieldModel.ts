// 「元のブランチ」の欄の選択肢と様子（純粋）。共通のダイアログとタスクの欄が同じものを使う
import { baseRefName, caseTwinOf, isLocalRef, localRef, sameBranch, worktreeBaseLabel, type WorktreeBase, type WorktreeBaseChoices, type WorktreeStart } from "@shared/foundation/worktreeBase";
import type { AskSelectState } from "@/foundation/ui/kit/ask";
import type { SelectOption } from "@/foundation/ui/kit/SelectOptions";

/** もうあるブランチの名前を入れたとき: checkout = そのブランチを取り出す、refuse = 決めさせない（作業場所を移すとき） */
export type OnExistingBranch = "checkout" | "refuse";

/** 欄の値（ブランチは完全な名前、コミットは番号。名前は refs/ で始まるので混ざらない） */
export const baseValueOf = (base: WorktreeStart): string => (base.kind === "branch" ? base.ref : base.sha);

const startOf = (value: string): WorktreeStart => (value.startsWith("refs/") ? { kind: "branch", ref: value } : { kind: "commit", sha: value });

/** 欄の選択肢（手元・リモートの組。はじめの元がコミット = 作業場所がブランチから外れているなら、先頭に足す） */
export function baseOptionsOf({ refs, initial }: WorktreeBaseChoices): SelectOption[] {
  const option = (group: string) => (ref: string): SelectOption => ({ value: ref, label: baseRefName(ref), group });
  return [
    ...(initial?.kind === "commit" ? [{ value: baseValueOf(initial), label: worktreeBaseLabel(initial) }] : []),
    ...refs.filter(isLocalRef).map(option("手元のブランチ")),
    ...refs.filter((ref) => !isLocalRef(ref)).map(option("リモートのブランチ（最後に取ってきたときの中身）")),
  ];
}

const FREE: AskSelectState = { disabled: false, note: null, blocked: false };

const refused = (note: string): AskSelectState => ({ disabled: true, note, blocked: true });

/** 入れたブランチの名前に合わせた欄の様子（もうあるブランチなら元は使わない。作れない・取り出せない名前なら決めさせない） */
export function baseFieldStateOf(name: string, { refs, in_use }: Pick<WorktreeBaseChoices, "refs" | "in_use">, onExisting: OnExistingBranch): AskSelectState {
  const ref = localRef(name);
  if (!refs.includes(ref)) {
    const twin = caseTwinOf(name, refs.filter(isLocalRef).map(baseRefName));
    return twin === null ? FREE : refused(`「${twin}」と大文字・小文字だけ違う名前は使えません（Mac では同じブランチになります）`);
  }
  if (onExisting === "checkout" && in_use.some((used) => sameBranch(used, ref))) return refused("本体などの作業場所で使っているブランチなので、取り出せません");
  return onExisting === "checkout"
    ? { disabled: true, note: "もうあるブランチなので、そのまま取り出します", blocked: false }
    : refused("同じ名前のブランチがもうあるので使えません");
}

/** 決めたときに送る元（もうあるブランチの名前なら「取り出す」。まだコミットがなく選ぶものもなければ null） */
export function chosenBase(name: string, refs: readonly string[], value: string): WorktreeBase | null {
  if (refs.includes(localRef(name))) return { kind: "checkout" };
  return value === "" ? null : startOf(value);
}
