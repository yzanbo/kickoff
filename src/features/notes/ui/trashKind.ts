// ゴミ箱の種類 ai_hidden_note（AI に見せないノート・フォルダ。AI に読ませない別の置き場に入る）の行の描き方。ui/contributes.ts が trashKinds に入れる
import { EyeOff, Folder } from "lucide-react";
import { NOTE_AREA_LABELS } from "@shared/notes/areas";
import type { TrashKindView } from "@/features/trash/ui";

export const aiHiddenNoteTrashKind: TrashKindView = { kind: "ai_hidden_note", icon: (item) => (item.is_dir ? Folder : EyeOff), badge: NOTE_AREA_LABELS.ai_hidden };
