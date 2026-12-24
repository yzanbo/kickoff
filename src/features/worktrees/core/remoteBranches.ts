// GitHub 側のブランチを消してよいかを確かめ、消す（事実を聞くのは、登録された受け手 = github。決まりは @shared/worktrees/remoteBranch）。GitHub 側のブランチを消す命令を流すのはここだけ
import { errorMessage } from "@shared/foundation/errors";
import { baseRefName } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import type { MoveBases } from "@/features/chat/core/index";
import { remoteTargetOf, remoteVerdict, verdictNotes, type RemoteBranchFacts, type RemoteBranchTarget, type RemoteDeleteRequest, type RemoteVerdict } from "@shared/worktrees/remoteBranch";
import { isStaleLease } from "@/foundation/core/workplace/git";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { branchTrackingOf, listRemotes, shaOf, trackingOf } from "@/foundation/core/workplace/reads";

/** GitHub に聞き終えるまでの上限（ms）。過ぎたら、答えの来ていないものを「聞けなかった」にする */
const CHECK_LIMIT_MS = 20_000;
/** 消す命令の上限（ms） */
const DELETE_TIMEOUT_MS = 60_000;
const MOVED = "確かめたあとで GitHub 側のコミットが変わったので、消しませんでした";

/** そのブランチの手元の控え */
const trackingRef = ({ remote, branch }: RemoteBranchTarget) => `refs/remotes/${remote}/${branch}`;

/** 聞いた答え（branch・tracked は手元だけで分かるので、聞く側では決めない） */
export interface RemoteBranchAnswer {
  facts: Omit<RemoteBranchFacts, "branch" | "tracked">;
  /** マージ済みの PR の最後のコミットのうち、手元で読めるもの（失うコミットを数えるときに除く） */
  merged_heads: string[];
}

/** GitHub に聞く関数（github が登録する） */
export interface RemoteBranchPort {
  check(project: Project, target: RemoteBranchTarget, signal: AbortSignal): Promise<RemoteBranchAnswer>;
}

export interface RemoteBranchCheck {
  verdict: RemoteVerdict;
  merged_heads: string[];
}

/** 消してよいと確かめたもの（作るのは remove の中の、聞き直して「消せる」だったときだけ。頼み = RemoteDeleteRequest のままでは消せない） */
interface ConfirmedRemoteDelete {
  target: RemoteBranchTarget;
  tip: string;
}

export class RemoteBranches {
  private port: RemoteBranchPort | null = null;

  constructor(private readonly deps: { workplace: Pick<WorkplaceKit, "projectScopes" | "git">; moveBases: Pick<MoveBases, "assertFree" | "reservedBy">; limitMs?: number }) {}

  provide(port: RemoteBranchPort): void {
    this.port = port;
  }

  /** 手元のブランチに当たる相手（なければ null）と、名前の違う追いかけ先。ブランチを消すと追いかけ先の設定も消えるので、消す前に読む */
  async targetOf(project: Project, branch: string): Promise<ReturnType<typeof remoteTargetOf>> {
    const repo = project.repo_path;
    const [tracking, remotes] = await Promise.all([branchTrackingOf(repo, branch), listRemotes(repo)]);
    return remoteTargetOf(branch, tracking, remotes);
  }

  /** 消してよいかを確かめる（投げない。確かめられなければ unknown） */
  async check(project: Project, target: RemoteBranchTarget): Promise<RemoteBranchCheck> {
    const { port } = this;
    if (!port) return { verdict: { kind: "unknown", reason: "GitHub に聞けません" }, merged_heads: [] };
    const repo = project.repo_path;
    try {
      const held = await this.deps.moveBases.reservedBy(repo, [trackingRef(target)]);
      if (held) return { verdict: { kind: "move_base", branch: baseRefName(held.ref), chat: held.chat }, merged_heads: [] };
      const tracking = await trackingOf(repo, target.branch);
      const tracked = (tracking?.remote === target.remote && tracking.branch === target.branch) || (await shaOf(repo, trackingRef(target))) !== null;
      const { facts, merged_heads } = await this.deps.workplace.projectScopes.run(project, () => port.check(project, target, AbortSignal.timeout(this.deps.limitMs ?? CHECK_LIMIT_MS)));
      return { verdict: remoteVerdict({ ...facts, branch: target.branch, tracked }), merged_heads };
    } catch (e) {
      return { verdict: { kind: "unknown", reason: errorMessage(e) }, merged_heads: [] };
    }
  }

  /** 頼まれた GitHub 側のブランチを消す（後片付けの手順）。確かめてから時間が経っているので全部を聞き直し、消せなくなっていたら理由を投げる。もうなければ何もしない */
  async remove(project: Project, { target, seen_tip }: RemoteDeleteRequest): Promise<void> {
    const { verdict } = await this.check(project, target);
    if (verdict.kind === "deleted" || verdict.kind === "never_pushed") return;
    if (verdict.kind !== "deletable") throw new Error(verdictNotes(verdict, null)[0] ?? "GitHub のリモートがありません");
    if (verdict.tip !== seen_tip) throw new Error(MOVED);
    await this.deleteConfirmed(project, { target, tip: verdict.tip });
  }

  /** 先が確かめたときのままのときだけ消す（聞き直してから消すまでの間に足されたコミットを消さないよう、GitHub に比べてもらう）。push.followTags の設定があっても、手元のタグを一緒に送らない */
  private async deleteConfirmed(project: Project, { target, tip }: ConfirmedRemoteDelete): Promise<void> {
    const ref = `refs/heads/${target.branch}`;
    const net = this.deps.workplace.git(project.repo_path, { timeout: DELETE_TIMEOUT_MS });
    // GitHub に聞き直す間に予約されることがある
    await this.deps.moveBases.assertFree(project.repo_path, [trackingRef(target)]);
    try {
      await this.deps.workplace.projectScopes.run(project, () => net.run(["push", "--no-follow-tags", `--force-with-lease=${ref}:${tip}`, target.remote, "--delete", ref]));
    } catch (e) {
      throw isStaleLease(e) ? new Error(MOVED) : e;
    }
  }
}
