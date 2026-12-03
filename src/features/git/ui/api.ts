// Git の API の呼び手（取り決めは @shared/git/contract.ts。作業場所は @/foundation/ui/api/workdir の workdirInput で渡す）
import { gitContract } from "@shared/git/contract";
import { client } from "@/foundation/ui/api/client";
import { workdirInput, type GitTarget } from "@/foundation/ui/api/workdir";

export const gitApi = client(gitContract);

/** コミットのルート（/git/commits/:hash…）の入力（作業場所の :projectId と ?worktree= に、コミットの番号 :hash を足す） */
export function commitInput<Q extends object = {}>(target: GitTarget, hash: string, query?: Q) {
  const input = workdirInput(target, query);
  return { params: { ...input.params, hash }, query: input.query };
}
