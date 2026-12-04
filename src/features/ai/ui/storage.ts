// ai の画面の保存（キーは kickoff:ai:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, family, flag } from "@/foundation/ui/storage";

export const storage = defineSettings("ai", {
  /**
   * ブラウザでログインの前に 1 回だけ出す注意（AI ごとの表の loginNotice。規約で許された形で動かすこと）を読んで進んだか（キーは AI の ID。
   * 設定の「接続」で「ログインに進む」を押したら立てる。やめたら立てずに、次に押したときもう一度出す。ProviderLoginButton.tsx）
   */
  loginNoticeSeen: family(flag(false)),
});
