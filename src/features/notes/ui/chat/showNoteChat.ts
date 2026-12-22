import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/notes/ui/storage";

// ノートのチャットの欄を開いた形にする（どのノートでも同じ設定。ノートを開くのは呼ぶ側）
export const showNoteChat = (): void => void writeSetting(storage.settings.chatOpen, true);
