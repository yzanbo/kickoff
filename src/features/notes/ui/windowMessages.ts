// ノートのウィンドウ間の知らせ（WindowMessageMap に足す。受けるのはメインのウィンドウの ./appHosts.ts）
import type { NoteArea } from "@shared/notes/areas";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウでそのノートを開く（chatId があればそのチャットの右の欄、なければノートのタブ。別ウィンドウの返答から「ノートに追加」したとき。openNote.ts） */
    openNote: { projectId: number; area: NoteArea; path: string; chatId: number | null };
    /** メインのウィンドウでそのノートを見せる（別ウィンドウの ⌘K などの showNote。見せる所はメインのウィンドウの画面で決める。line はそのノートで移る行） */
    showNote: { projectId: number; area: NoteArea; path: string; line?: number };
    /** ノート（フォルダならその中）の名前を変えた・動かした（toProjectId・toArea は欄の間で動かしたときの行き先）。別ウィンドウで開いているノートが付いていく（NotePopoutPage） */
    noteMoved: { projectId: number; area: NoteArea; from: string; toProjectId: number; toArea: NoteArea; to: string };
  }
}
