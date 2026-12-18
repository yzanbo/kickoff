// 1 回だけ聞く頼みの呼び手（取り決めは @shared/ai/contract.ts の aiAskContract。モデルの一覧・軽い既定・入力欄の要約）
import { aiAskContract } from "@shared/ai/contract";
import { client } from "@/foundation/ui/api/client";

export const askApi = client(aiAskContract);
