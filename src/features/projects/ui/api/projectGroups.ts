import { projectGroupContract } from "@shared/projects/groupContract";
import { client } from "@/foundation/ui/api/client";

/** プロジェクトのグループの取り決めの呼び手（所属は projects.ts の updateProject・reorderProjects） */
export const projectGroupsApi = client(projectGroupContract);
