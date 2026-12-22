// 片付けの計画（何が残っているか）の店と、片付けを頼む操作。計画は少し古くてもよい（押したときにコアが調べ直し、増えていれば消さずに出し直す）
import { errorMessage } from "@shared/foundation/errors";
import type { ClosingBody, ClosingOutcome, ClosingPlan } from "@shared/tasks/closing";
import { alert } from "@/foundation/ui/kit/ask";
import { thisWindowId } from "@/foundation/ui/navigation/windowId";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

const keyOf = (projectId: number, number: number): string => `${projectId}:${number}`;
const paramsOf = (key: string): { projectId: number; number: number } => {
  const [projectId, number] = key.split(":").map(Number);
  return { projectId: projectId ?? 0, number: number ?? 0 };
};

const planStore = createKeyedStore<string, ClosingPlan>({
  load: (key) => tasksApi("GET /api/projects/:projectId/tasks/:number/cleanup", { params: paramsOf(key) }),
  // 開くたびに調べ直す（ワークツリーの中の変更は、知らせが来ない）
  maxAge: 0,
  refreshOnFocus: true,
  reloadOn: {
    worktrees_changed: (e, key) => e.project_id === paramsOf(key).projectId,
    // 片付けの始まり・終わり、つないだチャットの出入りと作業中
    tasks: (e, key) => e.project_id === paramsOf(key).projectId && (e.number === null || e.number === paramsOf(key).number),
  },
});

/** 計画（調べている間・調べられなかったときは data がない） */
export const useClosingPlan = (projectId: number, number: number) => useKeyedStore(planStore, keyOf(projectId, number));

/** もう一度調べる（失敗は店の error に出る） */
export const reloadClosingPlan = (projectId: number, number: number): void => void planStore.reload(keyOf(projectId, number)).catch(() => undefined);

/** 片付けを頼む（最後まで待つ）。1 件の画面と計画に応答を入れて返す。断られたら理由をお知らせで出し、null */
export async function closeTask(projectId: number, number: number, body: Omit<ClosingBody, "window_id">): Promise<ClosingOutcome | null> {
  const params = { projectId, number };
  try {
    const outcome = await tasksApi("POST /api/projects/:projectId/tasks/:number/cleanup", { params, body: { ...body, window_id: thisWindowId() } });
    if (outcome.kind === "changed") planStore.set(keyOf(projectId, number), outcome.plan);
    else putTaskDetail(projectId, outcome.task);
    return outcome;
  } catch (e) {
    await alert("片付けられませんでした", errorMessage(e));
    return null;
  }
}
