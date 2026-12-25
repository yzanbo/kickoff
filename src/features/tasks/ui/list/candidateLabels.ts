// タスク候補の一覧の操作の文言（右上のボタン・フォルダの行のボタン・右クリックで同じ）。ノートの一覧と同じ操作は、ノートと同じ言葉をそのまま使う
import { NOTE_ITEM_LABELS } from "@shared/notes/itemLabels";

export const CANDIDATE_ITEM_LABELS = { ...NOTE_ITEM_LABELS, newCandidate: "新しいタスク候補" } as const;
