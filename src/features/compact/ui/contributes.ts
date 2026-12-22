// 拡張点への登録（app/renderer/registry.ts が読む）: 入力欄の右下のコンテキストのメーター・プロジェクトの設定の「圧縮前・圧縮後指示」の節・書きかけの片付け
import { chatDrafts } from "@/features/chat/ui";
import { composerSlots } from "@/features/composer/ui";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { projectCompactItems, projectCompactSection } from "./settingsSections";
import { compactAppItems, compactAppSection } from "./appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { compactHosts } from "./appHosts";
import { endHeldEdit } from "./heldEdit";
import { storage } from "./storage";

export const contributes = [
  composerSlots.item({ kind: "meter", id: "context", load: () => import("./ContextMeter").then((m) => m.ComposerMeter) }),
  settingsSections.item(projectCompactSection),
  ...projectCompactItems.map((i) => settingsItems.item(i)),
  // アプリの設定の節・欄
  settingsSections.item(compactAppSection),
  ...compactAppItems.map((i) => settingsItems.item(i)),
  // 書きかけの片付け（消したプロジェクトの圧縮指示・消えたチャットの預かった指示の書き直し）
  ...compactHosts.map((h) => appHosts.item(h)),
  chatDrafts.item({ id: "compact", families: [storage.settings.heldEdit, storage.settings.heldEditText, storage.settings.heldEditAttachments], forget: endHeldEdit }),
];
