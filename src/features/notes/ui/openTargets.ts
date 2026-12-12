// ノートを開く行き先（open({ kind: "note" })。開き方は openNote.ts が決める: どのチャットから開いたか（fromChatId）か場所（place）を渡せば
// 設定の開き方（そのチャットの右の欄 / 別ウィンドウ）で、なければツールパネルのノート（開いているチャットはチャットタブに残る）
import type { ChatVisual } from "@shared/visuals/aiVisual";
import { errorMessage } from "@shared/foundation/errors";
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { openNoteFromChat, showNote } from "./openNote";
import { recordOpened } from "@/features/palette/ui";
import { noteRecent } from "./noteRecent";
import { saveVisualToNote } from "@/features/notes/ui/links/saveVisualNote";
import type { NoteArea } from "@shared/notes/areas";

declare module "@/foundation/ui/navigation/open" {
  interface OpenTargetMap {
    /** プロジェクトのノート（area は置き場で省けば notes。path は置き場のフォルダからの相対。line はそのノートで移る行） */
    note: { projectId: number; area?: NoteArea; path: string; line?: number; place?: "side" | "window" };
    /** AI が描いた図をノートに保存して開く（名前は作った日付と題名。開き方はチャットからノートを開くときと同じ。失敗は onError に文で返す） */
    noteFromVisual: { projectId: number; visual: ChatVisual; onError: (message: string) => void };
  }
}

export const noteTarget: OpenTargetHandler<"note"> = {
  kind: "note",
  open({ projectId, area, path, line, place }, { replace, fromChatId, byAi }) {
    // AI が開いたことを ⌘K の最近開いたものに添える（開いたノートのタブが描いた知らせと重なっても 1 回に数える）
    if (byAi) recordOpened(noteRecent(projectId, area ?? "notes", path), { byAi: true });
    if ((fromChatId != null || place) && !line) openNoteFromChat({ projectId, area, path, chatId: fromChatId ?? null, place });
    else showNote(projectId, path, { line, replace, area });
    return true;
  },
};

export const noteFromVisualTarget: OpenTargetHandler<"noteFromVisual"> = {
  kind: "noteFromVisual",
  open({ projectId, visual, onError }, { fromChatId }) {
    saveVisualToNote(visual, fromChatId ?? null, projectId).catch((e: unknown) => onError(errorMessage(e)));
    return true;
  },
};
