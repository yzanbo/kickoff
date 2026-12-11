// プロジェクトの信頼の呼び手（取り決めは @shared/projectTrust/contract.ts。コアのルートは core/routes.ts）
import { projectTrustContract } from "@shared/projectTrust/contract";
import { client } from "@/foundation/ui/api/client";

export const projectTrustApi = client(projectTrustContract);
