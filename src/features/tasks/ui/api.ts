// タスクの API の呼び手（取り決めは @shared/tasks/contract.ts。コアのルートは core/routes.ts）
import { taskContract } from "@shared/tasks/contract";
import { client } from "@/foundation/ui/api/client";

export const tasksApi = client(taskContract);
