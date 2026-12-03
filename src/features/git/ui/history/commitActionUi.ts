// コミットの操作（チェリーピック・リバート・リセット・ファイルを戻す）の画面の表。確かめの表 BRANCH_ACTION_UI に広げる
import type { GitBranchAction, GitResetMode } from "@shared/git/types";
import { GIT_RESET_MODE_LABELS } from "@shared/git/labels";
import { choose, confirm } from "@/foundation/ui/kit/ask";
import type { BranchActionContext } from "./branchActionUi";

type CommitActionKind = Extract<GitBranchAction["action"], "cherry_pick" | "revert" | "reset" | "restore_files">;
type BodyOf<K extends CommitActionKind> = Extract<GitBranchAction, { action: K }>;

/** リセットの仕方ごとの説明（選ぶダイアログに並べる） */
const RESET_HELP: Record<GitResetMode, string> = {
  soft: "取り消したコミットの変更を、ステージしたまま残します",
  mixed: "取り消したコミットの変更を、ステージせずに作業場所に残します",
  hard: "取り消したコミットの変更も、コミットしていない変更も捨てます",
};

/** チェリーピック・リバートの確かめ（ファイルが入れ替わるので、作業中のチャット・コミットしていない変更の注意を添える） */
async function confirmPick<K extends "cherry_pick" | "revert">(ctx: BranchActionContext, kind: K, hash: string, label: string): Promise<BodyOf<K> | null> {
  const where = ctx.current ? `「${ctx.current}」` : "いまのコミット（ブランチから外れています）";
  const message =
    kind === "cherry_pick"
      ? `「${label}」の変更だけを、${where}に新しいコミットとして持ってきます。`
      : `「${label}」の変更を打ち消すコミットを、${where}に作ります（マージのコミットなら、1 つ目の親との差を打ち消します）。`;
  const ok = await confirm({
    title: kind === "cherry_pick" ? `「${label}」をチェリーピック` : `「${label}」をリバート`,
    message: [message, "衝突したら止まり、ツールパネルの変更で解いてから続けます（取りやめることもできます）。", ...ctx.filesWarning()].join("\n\n"),
    confirmLabel: kind === "cherry_pick" ? "チェリーピック" : "リバート",
  });
  return ok && ({ action: kind, hash } as BodyOf<K>);
}

/** リセットの仕方を選んでもらう（既定は混合 = 変更を失わない）。ハードでコミットしていない変更があれば、捨てることを確かめ直す */
async function pickReset(ctx: BranchActionContext, to: string, label: string): Promise<BodyOf<"reset"> | null> {
  const target = ctx.current ? `「${ctx.current}」` : "いまのコミット（ブランチから外れています）";
  const picked = await choose<GitResetMode>({
    title: `${target}を「${label}」へリセット`,
    message: [
      `${target}が指すコミットを「${label}」に動かします。`,
      ...(["soft", "mixed", "hard"] as const).map((m) => `${GIT_RESET_MODE_LABELS[m]}: ${RESET_HELP[m]}`),
      ...ctx.filesWarning(),
    ].join("\n\n"),
    choices: [
      { value: "soft", label: GIT_RESET_MODE_LABELS.soft },
      { value: "mixed", label: GIT_RESET_MODE_LABELS.mixed, primary: true },
      { value: "hard", label: GIT_RESET_MODE_LABELS.hard, danger: true },
    ],
  });
  if (!picked) return null;
  const mode = picked.value;
  if (mode === "hard" && ctx.dirty) {
    const sure = await confirm({
      title: "コミットしていない変更を捨てます",
      message: "ハードでリセットすると、コミットしていない変更（ステージしたものも）が消え、元に戻せません。",
      confirmLabel: "捨ててリセット",
      danger: true,
    });
    if (!sure) return null;
  }
  return { action: "reset", to, mode };
}

/** コミットの操作の表（name はコミットの番号、label は短い番号） */
export const COMMIT_ACTION_UI = {
  cherry_pick: { label: "チェリーピック", operation: "cherry-pick", prepare: (ctx: BranchActionContext, hash: string, label: string) => confirmPick(ctx, "cherry_pick", hash, label) },
  revert: { label: "リバート", operation: "revert", prepare: (ctx: BranchActionContext, hash: string, label: string) => confirmPick(ctx, "revert", hash, label) },
  reset: { label: "リセット", prepare: pickReset },
  // 戻すファイルと版は、ファイルのメニュー（useCommitFileActions）が確かめて送る
  restore_files: { label: "ファイルを戻す" },
} as const;
