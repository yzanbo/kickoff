// 作業場所を移してから送る予約をするときの、すぐ済む確かめ（移す先があるか・名前が使えるか・変更を持っていけるか）。用意と移すのは mover.ts
import { newWorktreeLabel, type MoveReservation, type ReserveMoveBody } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import { isLocalRef, localRef } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import { workdirOf, type PlannedMove } from "@/features/chat/core/index";
import { keepBase } from "@/features/workplaceMove/core/moveBase";
import { CARRY_ONLY_NEW, otherPlace, requireCarriable, workplaceMoveRefusal, type WorkplaceUserMoveDeps } from "@/features/workplaceMove/core/userMove";
import { Invalid } from "@/foundation/core/errors";
import { cutOffWorktree } from "@/foundation/core/workplace/cutOff";
import { caseTwinProblem, hasRef, shaOf } from "@/foundation/core/workplace/reads";
import { branchHolder, newWorktreeProblem, worktreePathFor, worktreeRootFor } from "@/foundation/core/workplace/worktrees";
import { readWork } from "./work";

/** もうあるブランチを取り出せるか。もうワークツリーがあれば、そのフォルダ（作らずに使う）。unfinished = そこにあるのは自分の作りかけ（用意に入ってから片付けて、作り直す） */
async function checkoutPlace(repo: string, branch: string, unfinished: boolean): Promise<string | null> {
  const twin = await caseTwinProblem(repo, branch);
  if (twin) throw new Invalid(twin);
  if (!(await hasRef(repo, localRef(branch)))) throw new Invalid(`ブランチ「${branch}」が見つかりません。作業場所を選び直してください`);
  const holder = await branchHolder(repo, branch);
  if (!holder || holder.prunable) return null;
  if (holder.root === (await worktreeRootFor(repo, branch))) {
    if (unfinished) return null;
    // 欠けたファイルがあるまま使うと、「消した」ものとしてコミットしうる
    if ((await cutOffWorktree(repo, holder.root)) !== null) throw new Invalid(`ブランチ「${branch}」のワークツリーは、作る途中か消す途中で止まっています: ${holder.root}。片付けるか、別の名前にしてください`);
    return holder.path;
  }
  throw new Invalid(`ブランチ「${branch}」は${holder.main ? "本体" : `ワークツリー（${holder.root}）`}で使っているので、取り出せません。別の名前にしてください`);
}

export async function planReservedMove(deps: Pick<WorkplaceUserMoveDeps, "reservedFolders" | "now">, project: Project, chat: Chat | null, { to, carry }: ReserveMoveBody, retry?: MoveReservation): Promise<PlannedMove> {
  const refusal = await workplaceMoveRefusal(chat, project);
  if (refusal) throw refusal;
  const from = chat?.worktree_path ?? null;
  if (to.kind === "new") {
    const branch = to.branch.trim();
    // やり直すときは、前の作りかけが同じ名前で残っていることがある（用意に入ってから、先に片付ける）
    const leftover = readWork(retry?.work);
    const own = leftover?.how === "branched" && leftover.branch === branch;
    if (to.base?.kind === "checkout" && chat) throw new Invalid("もうあるブランチを取り出せるのは、新しいチャットを始めるときだけです");
    // 新しいチャットで元を省いたら、もうあるブランチは取り出す
    const checkout = to.base?.kind === "checkout" || (!chat && !own && to.base === null && (await hasRef(project.repo_path, localRef(branch))));
    if (checkout) {
      const folder = await checkoutPlace(project.repo_path, branch, leftover?.how === "checked_out" && !leftover.ready && leftover.branch === branch);
      if (folder !== null) return planReservedMove(deps, project, chat, { to: { kind: "existing", path: folder }, carry: false });
    }
    const problem = checkout || own ? null : await newWorktreeProblem(project.repo_path, branch);
    if (problem) throw new Invalid(problem);
    // 元が同じまま予約し直すなら、待つ間に元のブランチが消えていても、予約したときのコミットから作れる
    const before = to.base?.kind === "branch" && retry?.to.base?.kind === "branch" && retry.to.base.ref === to.base.ref ? retry.to.base_sha : undefined;
    const sha = to.base?.kind === "branch" ? ((await shaOf(project.repo_path, to.base.ref)) ?? before ?? null) : null;
    if (to.base?.kind === "branch" && sha === null) throw new Invalid("元に選んだブランチが見つかりません。選び直してください");
    // 持っていくかを選び直したのでなければ、作業場所が変わったあとは持っていかない（mover.ts）ので、ここで止めない
    const moved = retry !== undefined && retry.fix !== "carry" && retry.from !== from;
    if (carry && !moved) await requireCarriable(chat ? workdirOf(chat, project) : project.repo_path);
    const place = { kind: "new" as const, branch, path: await worktreePathFor(project.repo_path, branch) };
    if (checkout || to.base?.kind === "checkout") return { to: { ...place, base: { kind: "checkout" }, label: `ワークツリー（${branch}）` }, from, carry };
    const kept = to.base?.kind === "branch" && !isLocalRef(to.base.ref) && sha !== null ? { base_sha: sha } : null;
    await keepBase(project.repo_path, to.base, kept?.base_sha, deps.now());
    return { to: { ...place, base: to.base, ...kept, label: newWorktreeLabel(branch, to.base) }, from, carry };
  }
  if (carry) throw new Invalid(CARRY_ONLY_NEW);
  const place = await otherPlace(deps, project, chat, to.kind === "main" ? null : to.path);
  const main: PlannedMove["to"] = { kind: "main", branch: null, base: null, path: null, label: "本体" };
  return { to: place ? { kind: "existing", branch: place.branch, base: null, path: place.path, label: `ワークツリー（${place.branch ?? place.path}）` } : main, from, carry };
}
