import type { WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import { useQuery, type QueryResult } from "@/foundation/ui/query";
import { workplaceMoveApi } from "./api";

/** 移す前の確かめ（元の場所の変更・動いているターミナルなど）を読む。chatId が null なら読まない。作業中のチャットの変更は増えるので、開くたびに読み直す */
export function useMoveCheck(chatId: number | null): QueryResult<WorkplaceMoveCheck> {
  return useQuery(chatId === null ? null : ["useMoveCheck", chatId], () => workplaceMoveApi("GET /api/chats/:chatId/workplace", { params: { chatId: chatId ?? 0 } }));
}
