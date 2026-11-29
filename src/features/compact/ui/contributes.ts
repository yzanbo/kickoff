// 拡張点への登録（app/renderer/registry.ts が読む）: 入力欄の右下のコンテキストのメーター・プロジェクトの設定の「圧縮前・圧縮後指示」の節・書きかけの片付け
import { composerSlots } from "@/features/composer/ui";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { projectCompactSection } from "./settingsSections";
import { autoCompactItem, compactAppSection } from "./appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";

export const contributes = [
  composerSlots.item({ kind: "meter", id: "context", load: () => import("./ContextMeter").then((m) => m.ComposerMeter) }),
  settingsSections.item(projectCompactSection),
  // アプリの設定の節・欄
  settingsSections.item(compactAppSection),
  settingsItems.item(autoCompactItem),
  // 消したプロジェクトの圧縮指示の書きかけを片付ける
  appHosts.item(projectDraftCleanup("compact.draftCleanup", [storage.settings.promptDraft])),
];
