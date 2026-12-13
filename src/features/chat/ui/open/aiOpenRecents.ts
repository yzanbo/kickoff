// AI のツールが開いた画面の中のもの（ファイル・差分・コミット・SQL の接続）を ⌘K の「最近開いたもの」に載せる形の登録先。
// 形を決めるのは持ち主の機能（files・git・database。chat より上なので、chat は形を知らない）。ツールパネルの画面とその 1 件・設定は ./aiToolViewItems.ts
import type { OpenViewRequest } from "@shared/chat/openView";
import { definePoint } from "@/foundation/ui/points";
import { recordOpened, type RecentRef } from "@/features/palette/ui";
import { isCommonProjectId } from "@/features/projects/ui";
import { aiToolViewRecents } from "./aiToolViewItems";

/** 頼み 1 つから、最近開いたものの形を作る（自分の種類でなければ null） */
type AiOpenRecent = (request: OpenViewRequest) => RecentRef | null;

export const aiOpenRecents = definePoint<AiOpenRecent>("aiOpenRecents");

/** AI のツールが開いたものの、最近開いたものの形（載せないものは空） */
function aiOpenedRefs(request: OpenViewRequest): RecentRef[] {
  // ツールパネルの画面とその 1 件・設定は、共通のチャットのものも載せる（共通にもある画面・設定だけを開くので、⌘K から開き直せる）
  if (request.kind === "tool_view" || request.kind === "settings") return aiToolViewRecents(request);
  // 共通のチャットの AI が開いたファイル・差分・コミット・SQL は載せない（共通にはファイル・履歴・DB の画面がなく、⌘K から開き直す所がない）
  if ("project_id" in request && isCommonProjectId(request.project_id)) return [];
  return aiOpenRecents.items().flatMap((toRecent) => toRecent(request) ?? []);
}

/** AI のツールが開いたものを「最近開いたもの」に載せる（AI が開いた印を付ける。開く前に載せ、開いた画面が載せ直しても印は残る） */
export function recordAiOpened(request: OpenViewRequest): void {
  for (const ref of aiOpenedRefs(request)) recordOpened(ref, { byAi: true });
}
