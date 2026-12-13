// AI の画面を開くツール（palette の open_tool_view）に渡す、「履歴」の画面のブランチ（左の一覧のその行とコミットを選ぶ。checkout しない）。
// ブランチは AI が git で探せるので、探すツールには出さない。履歴の左の一覧に出るローカルのブランチだけを受ける
import { git } from "@/foundation/core/workplace/git";
import { gitPrefix } from "@/foundation/core/workplace/reads";
import type { PaletteAiItems } from "@/features/palette/core/index";
import { GIT_VIEW_NAMES } from "@shared/git/viewNames";

/** AI の渡したブランチの名前（「-」始まりは git のオプションと取り違えるので断る。空白・制御文字のある名前もブランチにはない） */
export function branchNameIn(given: string): string {
  const name = given.trim().replace(/^refs\/heads\//, "");
  if (!name || name.startsWith("-") || /[\s\u0000-\u001f]/.test(name)) throw new Error(`ブランチの名前「${given}」が正しくありません`);
  return name;
}

/** palette に登録するもの（ブランチはチャットの作業場所の Git で確かめる） */
export function branchAiItems(): PaletteAiItems<unknown> {
  return {
    view: GIT_VIEW_NAMES.history.id,
    help: "ローカルのブランチの名前（「main」「feature/x」）。左の一覧のその行と、その先頭のコミットを選ぶ（checkout しない）",
    async resolve(place, item) {
      const name = branchNameIn(item);
      if ((await gitPrefix(place.workdir)) === null) throw new Error(`このチャットの作業場所（${place.workdir}）は Git で管理していないので、ブランチはありません`);
      const found = (await git(place.workdir).maybe(["rev-parse", "--verify", "--quiet", `refs/heads/${name}`])).trim();
      if (!found) throw new Error(`ブランチ「${name}」がありません（履歴で選べるのはローカルのブランチだけ。git branch で確かめる）`);
      return { item: { kind: "branch", name }, label: `ブランチ「${name}」` };
    },
  };
}
