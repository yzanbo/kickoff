// プッシュの送り先を利用者に聞く（変更の画面のプッシュと、PR を作る前のプッシュ）。文と選択肢は pushTargetModel.ts、断るのはコアの pushTo
import { PUSH_TARGET_REQUIRED, type PushDestination, type PushTargetInfo } from "@shared/git/pushTarget";
import { ApiError } from "@/foundation/ui/api/http";
import { choose } from "@/foundation/ui/kit/ask";
import { pushTargetQuestion } from "./pushTargetModel";

/** 聞いた答え（destination がなければ、聞くまでもなく送ってよい） */
export interface PushAnswer {
  destination?: PushDestination;
}

interface AskOptions {
  /** いまの送り先を読む */
  load: () => Promise<PushTargetInfo>;
  /** 同じ名前のブランチだけを出す（PR を作る前） */
  sameNameOnly?: boolean;
}

/** 送り先を聞く（名前がずれていなければ聞かずに返す。やめたら null。読めなければ投げる） */
export async function askPushTarget({ load, sameNameOnly }: AskOptions): Promise<PushAnswer | null> {
  const info = await load();
  const question = pushTargetQuestion(info, { sameNameOnly });
  if (!question || info.target.kind !== "crossed") return {};
  const picked = await choose(question);
  return picked && { destination: { to: picked.value, seen_upstream: info.target.upstream } };
}

/** answer の送り先で送る。コアが送り先を選ぶよう断ったら（聞いたあとで変わった・聞いていない）、読み直して 1 回だけ聞いて送り直す。やめたら null */
export async function sendPush<T>(answer: PushAnswer, options: AskOptions, send: (destination?: PushDestination) => Promise<T>): Promise<T | null> {
  try {
    return await send(answer.destination);
  } catch (e) {
    if (!(e instanceof ApiError && e.code === PUSH_TARGET_REQUIRED)) throw e;
    const again = await askPushTarget(options);
    return again && send(again.destination);
  }
}
