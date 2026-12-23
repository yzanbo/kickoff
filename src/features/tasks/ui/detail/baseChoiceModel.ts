// 頼むボタンの［作業場所］の「元のブランチ」の欄の計算（選択肢と様子の決まりは、共通のダイアログと同じ baseFieldModel）
import { baseRefName, isLocalRef, type NewWorktree, type WorktreeBaseChoices } from "@shared/foundation/worktreeBase";
import type { AskSelectState } from "@/foundation/ui/kit/ask";
import type { SelectOption } from "@/foundation/ui/kit/SelectOptions";
import { baseFieldStateOf, baseOptionsOf, baseValueOf, chosenBase, type OnExistingBranch } from "@/foundation/ui/workplace/baseFieldModel";

/** 「元のブランチ」の欄 */
export interface BaseChoice {
  /** 選択肢（まだコミットがなく、選ぶものもなければ空で、欄を出さない） */
  options: readonly SelectOption[];
  /** 欄に見せている元（送るのも同じもの） */
  value: string;
  state: AskSelectState;
  /** 始めるときに作るワークツリー（一覧を読んでいる・読めない・名前が空か使えないなら null で、始められない） */
  newWorktree: NewWorktree | null;
}

/**
 * 入れた名前（name）と選んだ元（picked。null なら選んでいない）から、欄と作るワークツリーを決める。choices は、読んでいる・読めない間は undefined
 * （読む前に始めると、見せていない元から作ることになる）。選んだ元が一覧からなくなっていれば、はじめの元に戻して見せる
 */
export function baseChoiceOf({ name, choices, picked, onExisting }: { name: string; choices: WorktreeBaseChoices | undefined; picked: string | null; onExisting: OnExistingBranch }): BaseChoice {
  const branch = name.trim();
  if (choices === undefined) return { options: [], value: "", state: { disabled: true, note: null, blocked: true }, newWorktree: null };
  const options = baseOptionsOf(choices);
  const initial = choices.initial ? baseValueOf(choices.initial) : (options[0]?.value ?? "");
  const value = options.find((o) => o.value === picked)?.value ?? initial;
  const state = baseFieldStateOf(branch, choices.refs, onExisting);
  return { options, value, state, newWorktree: branch === "" || state.blocked ? null : { branch, base: chosenBase(branch, choices.refs, value) } };
}

/** もうあるブランチの名前（はじめの名前と AI の案は、これと重ならない名前にする）。一覧を読む前は、ワークツリーが使っているものだけ */
export function takenBranchesOf(worktreeBranches: readonly (string | null)[], choices: WorktreeBaseChoices | undefined): (string | null)[] {
  return [...worktreeBranches, ...(choices?.refs.filter(isLocalRef).map(baseRefName) ?? [])];
}
