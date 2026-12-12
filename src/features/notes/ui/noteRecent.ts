// ⌘K の「最近開いたもの」でノートを指すもの（⌘K の行・ノートのタブ・別ウィンドウ・開く受け手で同じものを作る。置き場が違えば別のノート）
import type { RecentRef } from "@/features/palette/ui";
import type { NoteArea } from "@shared/notes/areas";

export const noteRecent = (projectId: number, area: NoteArea, path: string): RecentRef => ({ kind: "note", id: `${area}:${path}`, projectId });
