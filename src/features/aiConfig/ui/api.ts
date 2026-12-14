// AI の設定の HTTP API の呼び手（取り決めは @shared/aiConfig/contract.ts）
import { aiConfigContract } from "@shared/aiConfig/contract";
import { client } from "@/foundation/ui/api/client";

export const aiConfigApi = client(aiConfigContract);
