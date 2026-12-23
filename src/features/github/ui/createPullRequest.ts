// PR を作る（ワークツリーの行の「PR を作る」と、履歴の「プッシュして PR を作る」）。先のプッシュの送り先を選ぶようコアに断られたら、聞いて送り直す
import type { PullRequestInfo } from "@shared/git/types";
import { gitApi, sendPush } from "@/features/git/ui";
import { workdirInput, type GitTarget } from "@/foundation/ui/api/workdir";
import { githubApi } from "./api/github";

/** branch を省けばいまのブランチ。送り先を聞かれてやめたら null */
export function createPullRequestAsking(target: GitTarget, branch?: string): Promise<PullRequestInfo | null> {
  // 送り先を聞くかは、GitHub の同じ名前のブランチと比べないと決まらない。先に聞かず、コアが断ったときだけ聞く
  const load = () => gitApi("GET /api/projects/:projectId/git/push-target", workdirInput(target, { branch }));
  return sendPush({}, { load, sameNameOnly: true }, (destination) => githubApi.createPullRequest(target, { branch, destination }));
}
