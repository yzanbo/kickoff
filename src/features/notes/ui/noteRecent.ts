// ⌘K の「最近開いたもの」でノートを指すもの（⌘K の行・ノートのタブ・別ウィンドウ・AI が開いたノートで同じものを作る。置き場が違えば別のノート）
import type { OpenViewRequest } from "@shared/chat/openView";
import type { NoteArea } from "@shared/notes/areas";
import type { RecentRef } from "@/features/palette/ui";

export const noteRecent = (projectId: number, area: NoteArea, path: string): RecentRef => ({ kind: "note", id: `${area}:${path}`, projectId });

/** AI のツール（open_note）が開いたノートの形（AI が開くのはノートのフォルダのノート。ほかの種類は null） */
export const aiOpenedNoteRecent = (request: OpenViewRequest): RecentRef | null => (request.kind === "note" ? noteRecent(request.project_id, "notes", request.path) : null);
