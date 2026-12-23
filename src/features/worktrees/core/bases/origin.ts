// ワークツリーの作り方（元から新しく作る・もうあるブランチを取り出す）を、頼まれたことといまの様子から決める
import { localRef, type WorktreeBase, type WorktreeStart } from "@shared/foundation/worktreeBase";
import { Conflict } from "@/foundation/core/errors";
import { defaultBaseOf, resolveBase, type ResolvedBase } from "@/foundation/core/workplace/bases";
import { caseTwinProblem, shaOf } from "@/foundation/core/workplace/reads";

/** 作り方: takes = もうあるブランチを使う（false なら新しく作る）、base = 新しく作るブランチの元（もうあるブランチを取り出すとき・まだコミットがないときは null）、start = その元の呼び名のもと */
export interface WorktreeOrigin {
  takes: boolean;
  base: ResolvedBase | null;
  start: WorktreeStart | null;
}

/** 頼まれたこと: base = 元（null なら fromDir のいまのブランチに任せる）、onlyNew = もうあるブランチは使わない（送り直しも受けない）、recorded = そのブランチを Kickoff が前に作ったときの元の記録（なければ null） */
export interface OriginRequest {
  base: WorktreeBase | null;
  fromDir: string;
  onlyNew?: boolean;
  recorded: { base_ref: string; base_sha: string } | null;
}

/** 作り方を決めてから作るまでの間に、ブランチが消えた・できた（黙って進めると、頼まれた元と違う中身になる） */
export const originChanged = (branch: string) => `作る間にブランチ「${branch}」の様子が変わったので、ワークツリーを作れませんでした。もう一度やり直してください`;

/** 新しいブランチだけを頼まれたのに、同じ名前のブランチがある（確かめたあとで、ほかが作った） */
export const branchTaken = (branch: string) => `同じ名前のブランチ「${branch}」がもうあります。別の名前にしてください`;

const TAKE_OUT: WorktreeOrigin = { takes: true, base: null, start: null };

/**
 * 頼まれたことと、いまのブランチの有無が食い違えば作らずに断る（決めてから作るまでに、同じ名前のブランチができた・消えたとき。
 * 黙って進めると、選んだ元と違う中身で始まる）。作ったばかりのブランチだけは、送り直しなのでそのまま使う
 * （先が元のコミットのまま。元のほうが先へ進んでいても、記録の元が同じで、ブランチが作ったときから動いていなければ同じ）。
 * 大文字・小文字だけ違うブランチがあるときも断る。base を省いたら（null）、ブランチがあれば取り出し、なければ fromDir のいまのブランチから作る
 */
export async function worktreeOriginOf(repo: string, branch: string, { base, fromDir, onlyNew = false, recorded }: OriginRequest): Promise<WorktreeOrigin> {
  const twin = await caseTwinProblem(repo, branch);
  if (twin) throw new Conflict(twin);
  const tip = await shaOf(repo, localRef(branch));
  if (onlyNew && tip !== null) throw new Conflict(branchTaken(branch));
  if (base?.kind === "checkout") {
    if (tip === null) throw new Conflict(`ブランチ「${branch}」がなくなったので、取り出せません。作業場所を選び直してください`);
    return TAKE_OUT;
  }
  if (base === null) {
    if (tip !== null) return TAKE_OUT;
    const start = await defaultBaseOf(repo, fromDir);
    return start ? { takes: false, base: await resolveBase(repo, start), start } : { takes: false, base: null, start: null };
  }
  if (tip !== null && base.kind === "branch" && recorded?.base_ref === base.ref && recorded.base_sha === tip) return { takes: true, base: { sha: tip, ref: base.ref }, start: base };
  const resolved = await resolveBase(repo, base);
  if (tip !== null && tip !== resolved.sha) throw new Conflict(`同じ名前のブランチ「${branch}」がもうあります。選んだ元からは作れないので、名前か元を選び直してください`);
  return { takes: tip !== null, base: resolved, start: base };
}
