// 拡張点への登録（app/renderer/registry.ts が読む）: 入力欄の定型文の列と、入力欄の右クリックの定型文の列の表示・非表示・プロジェクトの設定の「定型文」の節・書きかけの片付け・編集欄のキー・⌘K の「定型文」の行・プロジェクトのグループを消す確かめの選択
import { keyItems } from "@/foundation/ui/commands";
import { appHosts } from "@/foundation/ui/shell/points";
import { snippetsHosts } from "./appHosts";
import { snippetsKeys } from "./keys";
import { composerSlots } from "@/features/composer/ui";
import { paletteSources } from "@/features/palette/ui";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { projectGroupDeleteChoices } from "@/features/projects/ui";
import { snippetGroupDeleteChoice } from "./groupDeleteChoice";
import { projectSnippetsItems, projectSnippetsSection } from "./settingsSections";
import { snippetsAppItems, snippetsAppSection, snippetRowItem } from "./appSettings";
import { snippetPaletteSource } from "./paletteSources";

export const contributes = [
  composerSlots.item({ kind: "topRow", id: "snippets", order: 10, load: () => import("./SnippetRow").then((m) => m.SnippetRowSlot) }),
  composerSlots.item({ kind: "menu", id: "snippets", order: 10, load: () => import("./SnippetRow").then((m) => m.SnippetRowToggleItem) }),
  settingsSections.item(projectSnippetsSection),
  ...projectSnippetsItems.map((i) => settingsItems.item(i)),
  // アプリの設定の節・欄
  settingsSections.item(snippetsAppSection),
  ...snippetsAppItems.map((i) => settingsItems.item(i)),
  settingsItems.item(snippetRowItem),
  ...snippetsHosts.map((h) => appHosts.item(h)),
  ...keyItems(snippetsKeys),
  paletteSources.item(snippetPaletteSource),
  projectGroupDeleteChoices.item(snippetGroupDeleteChoice),
];
