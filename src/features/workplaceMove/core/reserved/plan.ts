// 作業場所を移してから送る予約をするときの、すぐ済む確かめ（移す先があるか・名前が使えるか・変更を持っていけるか）。用意と移すのは mover.ts
import fs from "node:fs";
import { newWorktreeLabel, type MoveReservation, type ReserveMoveBody } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import { localRef } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import { workdirOf, type PlannedMove } from "@/features/chat/core/index";
import { CARRY_ONLY_NEW, existingPlace, workplaceMoveRefusal, type WorkplaceUserMoveDeps } from "@/features/workplaceMove/core/userMove";
import { Invalid } from "@/foundation/core/errors";
import { carryRefusal } from "@/foundation/core/workplace/carry";
import { caseTwinProblem, hasRef } from "@/foundation/core/workplace/reads";
import { branchHolder, newWorktreeProblem, worktreePathFor, worktreeRootFor } from "@/foundation/core/workplace/worktrees";
import { readWork } from "./work";

/** もうあるブランチを取り出せるか。もうワークツリーがあれば、そのフォルダ（作らずに使う） */
async function checkoutPlace(repo: string, branch: string): Promise<string | null> {
  const twin = await caseTwinProblem(repo, branch);
  if (twin) throw new Invalid(twin);
  if (!(await hasRef(repo, localRef(branch)))) throw new Invalid(`ブランチ「${branch}」が見つかりません。作業場所を選び直してください`);
  const holder = await branchHolder(repo, branch);
  if (!holder || holder.prunable) return null;
  if (holder.root === (await worktreeRootFor(repo, branch))) return holder.path;
  throw new Invalid(`ブランチ「${branch}」は${holder.main ? "本体" : `ワークツリー（${holder.root}）`}で使っているので、取り出せません。別の名前にしてください`);
}

export async function planReservedMove(deps: Pick<WorkplaceUserMoveDeps, "reservedFolders">, project: Project, chat: Chat | null, { to, carry }: ReserveMoveBody, retry?: MoveReservation): Promise<PlannedMove> {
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
      const folder = await checkoutPlace(project.repo_path, branch);
      if (folder !== null) return planReservedMove(deps, project, chat, { to: { kind: "existing", path: folder }, carry: false });
    }
    const problem = checkout || own ? null : await newWorktreeProblem(project.repo_path, branch);
    if (problem) throw new Invalid(problem);
    if (to.base?.kind === "branch" && !(await hasRef(project.repo_path, to.base.ref))) throw new Invalid("元に選んだブランチが見つかりません。選び直してください");
    if (carry) {
      const dir = chat ? workdirOf(chat, project) : project.repo_path;
      const problemOfCarry = fs.existsSync(dir) ? await carryRefusal(dir) : "元の作業場所のフォルダがないので、変更は持っていけません";
      if (problemOfCarry) throw new Invalid(problemOfCarry);
    }
    const place = { kind: "new" as const, branch, path: await worktreePathFor(project.repo_path, branch) };
    if (checkout || to.base?.kind === "checkout") return { to: { ...place, base: { kind: "checkout" }, label: `ワークツリー（${branch}）` }, from, carry };
    return { to: { ...place, base: to.base, label: newWorktreeLabel(branch, to.base) }, from, carry };
  }
  if (carry) throw new Invalid(CARRY_ONLY_NEW);
  const place = await existingPlace(deps, project, to.kind === "main" ? null : to.path);
  if (chat && (place?.path ?? null) === from) throw new Invalid("いまと同じ作業場所です");
  const main: PlannedMove["to"] = { kind: "main", branch: null, base: null, path: null, label: "本体" };
  return { to: place ? { kind: "existing", branch: place.branch, base: null, path: place.path, label: `ワークツリー（${place.branch ?? place.path}）` } : main, from, carry };
}
