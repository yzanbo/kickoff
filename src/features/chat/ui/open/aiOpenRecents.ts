// AI のツールが開いた画面の中のもの（ファイル・差分・コミット・SQL の接続）を ⌘K の「最近開いたもの」に載せる形の登録先。
// 形を決めるのは持ち主の機能（files・git・database。chat より上なので、chat は形を知らない）
import type { OpenViewRequest } from "@shared/chat/openView";
import { definePoint } from "@/foundation/ui/points";
import { recordOpened, type RecentRef } from "@/features/palette/ui";
import { isCommonProjectId } from "@/features/projects/ui";

/** 頼み 1 つから、最近開いたものの形を作る（自分の種類でなければ null） */
type AiOpenRecent = (request: OpenViewRequest) => RecentRef | null;

export const aiOpenRecents = definePoint<AiOpenRecent>("aiOpenRecents");

/**
 * AI のツールが開いたものを「最近開いたもの」に載せる（AI が開いた印を付ける）。
 * 共通のチャットの AI が開いたものは載せない（共通にはファイル・履歴・DB の画面がなく、⌘K から開き直す所がない）
 */
export function recordAiOpened(request: OpenViewRequest): void {
  if ("project_id" in request && isCommonProjectId(request.project_id)) return;
  for (const toRecent of aiOpenRecents.items()) {
    const ref = toRecent(request);
    if (ref) recordOpened(ref, { byAi: true });
  }
}
