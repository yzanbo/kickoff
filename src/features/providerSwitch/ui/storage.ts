// providerSwitch の画面の保存（キーは kickoff:providerSwitch:<名前の kebab>）
import { defineSettings, flag } from "@/foundation/ui/storage";

export const storage = defineSettings("providerSwitch", {
  /** チャットの AI を切り替える前に確かめるか（すべてのチャットで共通） */
  confirmSwitch: flag(true),
});
