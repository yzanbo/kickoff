// タスクの API の呼び手（取り決めは @shared/tasks/contract.ts。コアのルートは core/routes.ts）
import { taskContract, taskWaitsContract } from "@shared/tasks/contract";
import { client } from "@/foundation/ui/api/client";

export const tasksApi = client(taskContract);

/** 完了待ちの API（付ける・外す・理由を直す・「✓」を消す） */
export const taskWaitsApi = client(taskWaitsContract);
