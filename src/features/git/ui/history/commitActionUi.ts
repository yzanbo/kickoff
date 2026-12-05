// コミットの操作（チェリーピック・リバート・リセット・ファイルを戻す・メッセージの書き直し）の画面の表。確かめの表 BRANCH_ACTION_UI に広げる
import type { GitCommit, GitResetMode } from "@shared/git/types";
import { GIT_RESET_MODE_LABELS, GIT_RESET_MODES } from "@shared/git/labels";
import { errorMessage } from "@shared/foundation/errors";
import { alert, choose, confirm } from "@/foundation/ui/kit/ask";
import type { BodyOf, BranchActionContext } from "./branchActionUi";
import { commitListText } from "./commitSelectionModel";
import { resetLostText } from "./resetModel";

/** リセットの仕方ごとの説明（選ぶダイアログに並べる） */
const RESET_HELP: Record<GitResetMode, string> = {
  soft: "取り消したコミットの変更を、ステージしたまま残します",
  mixed: "取り消したコミットの変更を、ステージせずに作業場所に残します",
  hard: "取り消したコミットの変更も、コミットしていない変更も捨てます",
};

/** チェリーピック・リバートの確かめの文（label は短い番号、where は持ってくる・打ち消す先、count はいくつか選んだときの件数） */
const PICK_TEXT = {
  cherry_pick: {
    name: "チェリーピック",
    effect: (label: string, where: string) => `「${label}」の変更だけを、${where}に新しいコミットとして持ってきます。`,
    effectMany: (count: number, where: string) => `選んだ ${count} 件のコミットの変更だけを、古い順に 1 件ずつ、${where}に新しいコミットとして持ってきます。`,
  },
  revert: {
    name: "リバート",
    effect: (label: string, where: string) => `「${label}」の変更を打ち消すコミットを、${where}に作ります（マージのコミットなら、1 つ目の親との差を打ち消します）。`,
    effectMany: (count: number, where: string) => `選んだ ${count} 件のコミットの変更を打ち消すコミットを、新しい順に 1 件ずつ、${where}に作ります（マージのコミットなら、1 つ目の親との差を打ち消します）。`,
  },
} as const;
/** 衝突したときの成り行き（確かめのダイアログに添える） */
const STOP_NOTE = "衝突したら止まり、ツールパネルの変更で解いてから続けます（取りやめることもできます）。";

/** 操作の行き先の見せ方（いまのブランチ。ブランチから外れていればそう書く） */
const headLabel = (ctx: BranchActionContext) => (ctx.current ? `「${ctx.current}」` : "いまのコミット（ブランチから外れています）");

type PickKind = keyof typeof PICK_TEXT;

/** チェリーピック・リバートを確かめて送るものを作る（hashes は当てる順。ファイルが入れ替わるので、作業中のチャット・コミットしていない変更の注意を添える） */
async function askPick<K extends PickKind>(ctx: BranchActionContext, kind: K, title: string, lines: string[], hashes: string[]): Promise<BodyOf<K> | null> {
  const ok = await confirm({ title, message: [...lines, ...ctx.filesWarning()].join("\n\n"), confirmLabel: PICK_TEXT[kind].name });
  return ok && ({ action: kind, hashes } as BodyOf<K>);
}

/** 1 つのコミットのチェリーピック・リバートの確かめ（label は短い番号） */
function confirmPick<K extends PickKind>(ctx: BranchActionContext, kind: K, hash: string, label: string) {
  const text = PICK_TEXT[kind];
  return askPick(ctx, kind, `「${label}」を${text.name}`, [text.effect(label, headLabel(ctx)), STOP_NOTE], [hash]);
}

/**
 * いくつか選んだコミットのチェリーピック・リバートの確かめ（commits は当てる順。件数と件名を並べる）。
 * 取りやめると、途中まで当てたものも含めて全部が元に戻る（git の --abort）
 */
export function confirmPickMany<K extends PickKind>(ctx: BranchActionContext, kind: K, commits: readonly Pick<GitCommit, "hash" | "subject">[]) {
  const text = PICK_TEXT[kind];
  const lines = [text.effectMany(commits.length, headLabel(ctx)), commitListText(commits), `${STOP_NOTE}取りやめると、当てた分も含めて全部が元に戻ります。`];
  return askPick(ctx, kind, `${commits.length} 件のコミットを${text.name}`, lines, commits.map((c) => c.hash));
}

/**
 * リセットの仕方を選んでもらう（既定は混合 = 変更を失わない）。どのブランチからもたどれなくなるコミットがあれば数と件名を添える（どの仕方でも同じ。リセットのあとゴミ箱に残る）。
 * ハードでコミットしていない変更があれば、捨てることを確かめ直す
 */
async function pickReset(ctx: BranchActionContext, to: string, label: string): Promise<BodyOf<"reset"> | null> {
  const head = headLabel(ctx);
  let lost: string | null;
  try {
    lost = resetLostText(await ctx.resetPreview(to));
  } catch (e) {
    await alert("見込みを調べられませんでした", errorMessage(e));
    return null;
  }
  const picked = await choose<GitResetMode>({
    title: `${head}を「${label}」へリセット`,
    // コミットしていない変更が残るかは仕方で違うので、添えるのは作業中のチャットの注意だけ（ハードは下で確かめ直す）
    message: [`${head}が指すコミットを「${label}」に動かします。`, ...GIT_RESET_MODES.map((m) => `${GIT_RESET_MODE_LABELS[m]}: ${RESET_HELP[m]}`), ...(lost ? [lost] : []), ...ctx.busyWarning()].join("\n\n"),
    choices: GIT_RESET_MODES.map((m) => ({ value: m, label: GIT_RESET_MODE_LABELS[m], primary: m === "mixed", danger: m === "hard" })),
  });
  if (!picked) return null;
  const mode = picked.value;
  if (mode === "hard" && ctx.dirty) {
    const sure = await confirm({
      title: "コミットしていない変更を捨てます",
      message: "ハードでリセットすると、コミットしていない変更（ステージしたものも）が消え、元に戻せません（Kickoff のゴミ箱にも残りません）。",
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
  // 戻すファイルとどのときの中身にするかは、ファイルのメニュー（useCommitMenuActions の restoreFile）が確かめて送る
  restore_files: { label: "ファイルを戻す" },
  // 書き直すダイアログと、そのあとの強制プッシュは、コミットのメニュー（useCommitMenuActions の reword）が送る
  reword: { label: "メッセージの書き直し" },
} as const;
