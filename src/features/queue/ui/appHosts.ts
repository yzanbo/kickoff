// queue がアプリの根に置く物: 起動したときの再開の確かめ（前回の終了で、作業の途中で止まった・自動で送るまま送信待ちが残ったチャットを、続けるか・送るか聞く）・
// 消したチャットの送信待ちの書き直しの片付け
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { onServerEvent } from "@/foundation/ui/api/events";
import { writeSetting } from "@/foundation/ui/storage";
import { RestartResumeHost } from "./restartResume/RestartResumeHost";
import { storage } from "./storage";
import { NO_QUEUED_EDITS } from "./storedQueuedEdits";

export const restartResumeHost: AppHost = { id: "restartResume", windows: "main", order: 160, Host: RestartResumeHost };

/** チャットを消したら、そのチャットの送信待ちの書き直しを消す（保存は全ウィンドウで共有なのでメインのウィンドウだけで） */
function useQueueDraftCleanup() {
  useEffect(() => onServerEvent("chat_deleted", (e) => writeSetting(storage.settings.queuedEdits(e.id), NO_QUEUED_EDITS)), []);
}

export const queueDraftCleanupHost: AppHost = { id: "queue.draftCleanup", windows: "main", useEffect: useQueueDraftCleanup };
