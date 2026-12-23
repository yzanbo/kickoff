// 片付けの計画（何が残っているか）の店と、片付けを頼む操作。計画は少し古くてもよい（押したときにコアが調べ直し、増えていれば消さずに出し直す）
import { errorMessage } from "@shared/foundation/errors";
import { isBusyPhase } from "@shared/chat/chatLive";
import type { ClosingBody, ClosingOutcome, ClosingPlan } from "@shared/tasks/closing";
import { alert } from "@/foundation/ui/kit/ask";
import { thisWindowId } from "@/foundation/ui/navigation/windowId";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import { changesUsers, changesWorking } from "./closingModel";
import { NOTHING_COUNTED_OUT, type CountedOut } from "./closingPicksModel";

/** 計画の key（まとめて除いて数えたものごとに分ける = 取り直しても、数え方が変わらない。リモートとブランチの名前に : と空白は入らない） */
const keyOf = (projectId: number, number: number, { deleting, remotes, merged }: CountedOut): string => [projectId, number, ...[deleting, remotes, merged].map((names) => names.join(" "))].join(":");
const paramsOf = (key: string) => {
  const [projectId, number, deleting, remotes, merged] = key.split(":");
  return { projectId: Number(projectId), number: Number(number), query: { deleting, remotes, merged } };
};

const planStore = createKeyedStore<string, ClosingPlan>({
  load: (key) => {
    const { query, ...params } = paramsOf(key);
    return tasksApi("GET /api/projects/:projectId/tasks/:number/cleanup", { params, query });
  },
  // 開くたびに調べ直す（ワークツリーの中の変更は、知らせが来ない）
  maxAge: 0,
  refreshOnFocus: true,
  reloadOn: {
    worktrees_changed: (e, key) => e.project_id === paramsOf(key).projectId,
    // 片付けの始まり・終わり、つないだチャットの出入りと作業中
    tasks: (e, key) => e.project_id === paramsOf(key).projectId && (e.number === null || e.number === paramsOf(key).number),
    // つないでいないチャットも、同じワークツリーで作業していれば消せない（tasks の知らせは、つないだチャットの分しか来ない）
    chat: (e, key) => planIn(key, (plan) => changesUsers(plan, e.chat)),
    chat_live: (e, key) => planIn(key, (plan) => changesWorking(plan, e.chat_id, isBusyPhase(e.live.phase))),
  },
});

/** 届いている計画を見る（まだなければ false） */
function planIn(key: string, test: (plan: ClosingPlan) => boolean): boolean {
  const plan = planStore.get(key).data;
  return plan !== undefined && test(plan);
}

/** 計画（out = まとめて除いて数えるもの。調べている間・調べられなかったときは data がない） */
export const useClosingPlan = (projectId: number, number: number, out: CountedOut) => useKeyedStore(planStore, keyOf(projectId, number, out));

/** もう一度調べる（失敗は店の error に出る） */
export const reloadClosingPlan = (projectId: number, number: number): void => void planStore.reload(keyOf(projectId, number, NOTHING_COUNTED_OUT)).catch(() => undefined);

/** 出し直しで届いた計画を入れる（out = この計画を数えたときに除いたもの）。選ぶ前の計画も中身が古いので入れ替え、数は取り直す */
export function putChangedPlan(projectId: number, number: number, out: CountedOut, plan: ClosingPlan): void {
  const [base, key] = [NOTHING_COUNTED_OUT, out].map((o) => keyOf(projectId, number, o));
  planStore.set(base, plan);
  planStore.set(key, plan);
  if (key !== base) planStore.invalidate(base);
}

/** 片付けを頼む（最後まで待つ）。1 件の画面に応答を入れて返す（出し直しの計画は putChangedPlan で入れる）。断られたら理由をお知らせで出し、null */
export async function closeTask(projectId: number, number: number, body: Omit<ClosingBody, "window_id">): Promise<ClosingOutcome | null> {
  const params = { projectId, number };
  try {
    const outcome = await tasksApi("POST /api/projects/:projectId/tasks/:number/cleanup", { params, body: { ...body, window_id: thisWindowId() } });
    if (outcome.kind !== "changed") putTaskDetail(projectId, outcome.task);
    return outcome;
  } catch (e) {
    await alert("片付けられませんでした", errorMessage(e));
    return null;
  }
}
