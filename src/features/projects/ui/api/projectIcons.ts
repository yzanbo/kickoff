import { projectContract } from "@shared/projects/contract";
import { client } from "@/foundation/ui/api/client";

/** プロジェクトの取り決めの呼び手（アイコンの画像の保存・外す・読む。ほかの呼び手は projects.ts の projectsApi） */
export const projectIconsApi = client(projectContract);
