// プッシュの送り先の決まり（コアの断りと、画面の確かめで同じ）。追いかけ先の名前が手元と違うブランチ（origin/develop から作った feat など）を
// そのままプッシュすると、別のブランチに変更が直接入る。黙って送らず、利用者に送り先を選んでもらう
import { trackingName, type Tracking } from "@shared/foundation/tracking";

export type PushTarget =
  /** 追いかけ先がない（リモートから消えて、設定だけが残っているときも）。同じ名前のブランチへ送り、追いかけるようにする */
  | { kind: "first" }
  /** 追いかけ先の名前が手元と同じ */
  | { kind: "same"; upstream: string }
  /** 追いかけ先の名前が手元と違う（upstream は「origin/develop」、upstream_branch は「develop」） */
  | { kind: "crossed"; upstream: string; upstream_branch: string };

/** 利用者が選んだ送り先（same_name = 同じ名前のブランチ。追いかけ先も直る・upstream = いまの追いかけ先）。seen_upstream は選んだときに見ていた追いかけ先 */
export interface PushDestination {
  to: "same_name" | "upstream";
  seen_upstream: string;
}

/** 送る前の見込み（GET /git/push-target） */
export interface PushTargetInfo {
  branch: string;
  target: PushTarget;
  /** リモートが 2 つ以上ある（送り先の名前に、リモートの名前も添える） */
  several_remotes: boolean;
  /** 同じ名前のブランチを公開するリモート（publishRemoteOf。決められなければ null） */
  publish_remote: string | null;
}

/** 同じ名前のブランチを公開するリモートを決められないときの文（コアの断りと、画面の押せない理由で同じ） */
export const NO_PUBLISH_REMOTE = "プッシュ先のリモートがありません（リモートが 2 つ以上あるときは、「origin」という名前のものへプッシュします）";

/** プッシュできない理由（送れれば null）。公開するリモートを決められなくても、追いかけ先があればそこへ送れる */
export function pushBlockedBy({ publish_remote, upstream }: { publish_remote: string | null; upstream: string | null }): string | null {
  return publish_remote !== null || upstream !== null ? null : NO_PUBLISH_REMOTE;
}

/** 送り先を選んでいない・選んだときと追いかけ先が違うプッシュを断る印（409。画面が送り先を聞いて送り直す） */
export const PUSH_TARGET_REQUIRED = "push_target_required";

export function pushTargetOf(branch: string, tracking: Tracking | null): PushTarget {
  if (!tracking || tracking.gone) return { kind: "first" };
  const upstream = trackingName(tracking);
  return tracking.branch === branch ? { kind: "same", upstream } : { kind: "crossed", upstream, upstream_branch: tracking.branch };
}

/** その送り先の指定で、送ってよいか */
export function acceptsDestination(target: PushTarget, destination: PushDestination | undefined): boolean {
  // 名前がずれていなければ、指定がなくても同じ名前へ送る（同じ名前を選んだあとで直っていたときも、行き先は変わらない）
  if (target.kind !== "crossed" && destination?.to !== "upstream") return true;
  return destination !== undefined && target.kind !== "first" && destination.seen_upstream === target.upstream;
}
