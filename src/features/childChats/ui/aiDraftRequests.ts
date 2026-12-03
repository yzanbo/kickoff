// AI の頼み（kickoff_chat の add_draft。コアの SSE chat_draft）を受けて、家系のチャットの入力欄に下書きを入れる。
import type { ChatDraftRequest } from "@shared/chat/openView";
import { useServerEvent } from "@/foundation/ui/api/events";
import { canOpenExternal } from "@/foundation/ui/external/native";
import { addChats, chatTargetName, knownChat } from "@/features/chat/ui";
import { putDraftQuietly } from "./putDraftQuietly";

/**
 * 入れる先のチャットの下書きの後ろに足し、親チャットに入れるなら「子チャットから渡した」のチップも付ける
 * （「親チャットに渡す」と同じ）。画面は移さず「〇〇に下書きを入れました［開く］」と知らせる
 */
function putDraft(request: ChatDraftRequest) {
  // 系譜のうち、まだ読み込んでいないチャットを一覧に入れる
  const unknown = request.lineage.filter((c) => !knownChat(c.id));
  if (unknown.length > 0) addChats(unknown);
  const target = request.lineage.at(-1);
  if (!target) return;
  const chat = knownChat(target.id) ?? target;
  putDraftQuietly(target.id, request.text, { from: request.from, message: `${chatTargetName(chat)}に下書きを入れました`, open: chat });
}

/** AI の下書きの頼みを受ける（Mac のアプリのメインのウィンドウだけ。開いているウィンドウの数だけ入れないように） */
export function useAiDraftRequests() {
  useServerEvent("chat_draft", (e) => {
    // Mac のアプリか（外で開ける = window.kickoff がある）
    if (canOpenExternal()) putDraft(e.request);
  });
}
