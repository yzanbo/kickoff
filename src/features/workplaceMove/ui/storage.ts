// workplaceMove の画面の保存（キーは kickoff:workplaceMove:<名前の kebab>）
import { defineSettings, flag } from "@/foundation/ui/storage";

export const storage = defineSettings("workplaceMove", {
  /** 作業場所を移す前に確かめるか（すべてのチャットで共通。新しいワークツリーへ移すときにコミットしていない変更がある場合は常に確かめる） */
  confirmMove: flag(true),
});
