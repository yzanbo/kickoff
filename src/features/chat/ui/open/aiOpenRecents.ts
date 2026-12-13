// AI のツールが開いたもの（AI の開く頼み open_view のすべて）を ⌘K の「最近開いたもの」に、AI が開いた印を付けて載せる 1 か所。
// ノート・画面の中のもの（ファイル・差分・コミット・SQL の接続）の形は持ち主の機能（notes・files・git・database。chat より上なので、chat は形を知らない）が
// 登録先 aiOpenRecents に登録する。ツールパネルの画面とその 1 件・設定は ./aiToolViewItems.ts、チャットは chat 自身の形。
// AI のブラウザのツールが開いたタブは open_view を通らないので browser が載せる
import type { OpenViewRequest } from "@shared/chat/openView";
import { shownInCommon } from "@shared/settings/settingsNames";
import { definePoint } from "@/foundation/ui/points";
import { recordOpened, type RecentRef } from "@/features/palette/ui";
import { isCommonProjectId } from "@/features/projects/ui";
import { aiToolViewRecents } from "./aiToolViewItems";
import { chatRecent } from "./chatRecent";

/** 持ち主が登録する、AI が開いたものの形 1 つ */
export interface AiOpenRecent {
  /** 頼み 1 つから、最近開いたものの形を作る（自分の種類でなければ null） */
  recent(request: OpenViewRequest): RecentRef | null;
  /**
   * 共通のチャットの AI が開いたものも載せる（共通のノート）。付けない形は共通のチャットのものを載せない
   * （ファイル・差分・コミット・SQL は、共通にはファイル・履歴・DB の画面がなく、⌘K から開き直す所がない）
   */
  common?: boolean;
}

export const aiOpenRecents = definePoint<AiOpenRecent>("aiOpenRecents");

/** AI のツールが開いたものの、最近開いたものの形（載せないものは空） */
function aiOpenedRefs(request: OpenViewRequest): RecentRef[] {
  // ツールパネルの画面とその 1 件・設定は、共通のチャットのものも載せる（共通にもある画面・設定だけを開くので、⌘K から開き直せる）
  if (request.kind === "tool_view" || request.kind === "settings") return aiToolViewRecents(request);
  // チャットは開くチャット（家系の最後）
  if (request.kind === "chat") {
    const target = request.lineage.at(-1);
    return target ? [chatRecent(target)] : [];
  }
  const common = isCommonProjectId(request.project_id);
  return aiOpenRecents.items().flatMap((shape) => (shownInCommon(shape, common) ? (shape.recent(request) ?? []) : []));
}

/** AI のツールが開いたものを「最近開いたもの」に載せる（AI が開いた印を付ける。開く前に載せ、開いた画面が載せ直しても印は残る） */
export function recordAiOpened(request: OpenViewRequest): void {
  for (const ref of aiOpenedRefs(request)) recordOpened(ref, { byAi: true });
}
