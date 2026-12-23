// 作業ツリーの状態（git status）（変更の読み方は @/foundation/core/workplace/status、途中の操作は operation、参照・ブランチ・remote は reads）
import type { GitStatus } from "@shared/git/types";
import { headRemoteOf, publishRemoteOf, trackingName } from "@shared/foundation/tracking";
import { gitOperation } from "@/foundation/core/workplace/operation";
import { gitPrefix, listRemotes, branchTrackingOf, namedTracking } from "@/foundation/core/workplace/reads";
import { statusIn } from "@/foundation/core/workplace/status";

/** プロジェクトのフォルダの Git の状態（Git で管理されていなければ repo: false）。リポジトリの中のフォルダなら、その中の変更だけ */
export async function gitStatus(repo: string): Promise<GitStatus> {
  const prefix = await gitPrefix(repo);
  if (prefix === null) return { repo: false };
  const [status, remotes, operation] = await Promise.all([statusIn(repo, prefix), listRemotes(repo), gitOperation(repo)]);
  // 見出しの名前は、リモートから消えた追いかけ先でも入り、手元のブランチを追いかけているときと見分けられない。プッシュ（pushTo）と同じ読み方にそろえる
  const tracking = status.branch ? await branchTrackingOf(repo, status.branch) : null;
  const named = namedTracking(tracking);
  const upstream = named && !named.gone ? trackingName(named) : null;
  const headRemote = status.branch ? headRemoteOf(status.branch, tracking, remotes) : null;
  return { repo: true, ...status, upstream, publish_remote: publishRemoteOf(remotes), head_remote: headRemote, operation };
}
