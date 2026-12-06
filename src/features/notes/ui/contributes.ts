// notes が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { keyItems } from "@/foundation/ui/commands";
import { openTargets } from "@/foundation/ui/navigation/open";
import { lazyPart } from "@/foundation/ui/points";
import { messageActions, type MessageMenuContext, type SelectionContext } from "@/features/conversation/ui";
import { composerSlots } from "@/features/composer/ui";
import { panelSurfaces, panelTabs } from "@/features/panel/ui";
import { noteFromVisualTarget, noteTarget } from "./openTargets";
import { noteTabKind } from "./noteTabKind";
import { noteSurface } from "./noteSurface";
import { allViewContributions, newProjectNoteField, projectTrashChoices, toolViewContributions } from "@/features/projects/ui";
import { aiHiddenProjectTrashChoice } from "./projectTrashChoice";
import { chatSideAdds } from "@/features/chatPanel/ui";
import { notesChatSideAdd, notesView } from "./projectViews";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { newProjectNoteDir, noteDirItem } from "./settings/settingsItems";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { notePopout } from "./popoutKinds";
import { paletteSources } from "@/features/palette/ui";
import { notePaletteSource, noteTextPaletteSource } from "./paletteSources";
import { commonNotesTrashItem, notesSection, noteOpenItem } from "./settings/appSettings";
import { appHosts } from "@/foundation/ui/shell/points";
import { notesHosts } from "./appHosts";
import { userViewPopouts, userViewTabs } from "@/features/userView/ui";
import { notePopoutUserView, noteTabUserView } from "./noteUserView";
import { allNotesView } from "./allNotes/allNotesView";
import { trashKinds } from "@/features/trash/ui";
import { aiHiddenNoteTrashKind } from "./trashKind";
import { hiddenFilesCommand } from "./tree/hiddenFiles";
import { newNoteCommand } from "./newNote";
import { notesKeys } from "./keys";

export const contributes = [
  panelTabs.item(noteTabKind),
  // AI の get_user_view に返すノートのタブ・別ウィンドウの説明（AI に見せないノートは名前を渡さない）
  userViewTabs.item(noteTabUserView),
  userViewPopouts.item(notePopoutUserView),
  panelSurfaces.item(noteSurface),
  openTargets.item(noteTarget),
  openTargets.item(noteFromVisualTarget),
  ...toolViewContributions(notesView),
  chatSideAdds.item(notesChatSideAdd),
  // 発言の右クリックの「ノート」の項目と、会話の文を選んだときの「ノート ▾」
  messageActions.item({ kind: "menu", id: "notes.menu", order: 10, Items: lazyPart<MessageMenuContext>(() => import("@/features/notes/ui/links/NoteMenuItems").then((m) => ({ default: m.NoteMenuItems }))) }),
  messageActions.item({ kind: "selection", id: "notes.selection", order: 10, Button: lazyPart<SelectionContext>(() => import("@/features/notes/ui/links/SelectionNoteButton").then((m) => ({ default: m.SelectionNoteButton }))) }),
  // プロジェクトの設定の基本情報の「ノートフォルダ」
  settingsItems.item(noteDirItem),
  // 新しいプロジェクトのダイアログの「ノートの保存先」
  newProjectNoteField.item(newProjectNoteDir),
  popoutKinds.item(notePopout),
  // ⌘K のノートとノート内の文言
  paletteSources.item(notePaletteSource),
  paletteSources.item(noteTextPaletteSource),
  // 入力欄の上のノートのピル
  composerSlots.item({ kind: "pill", id: "notes", order: 10, load: () => import("@/features/notes/ui/links/NoteChip").then((m) => m.ComposerNotePill) }),
  // アプリの設定の節・欄
  settingsSections.item(notesSection),
  settingsItems.item(noteOpenItem),
  settingsItems.item(commonNotesTrashItem),
  // ゴミ箱の AI に見せないノートの行（印付き）と、プロジェクトをゴミ箱に入れる確かめの「残す / 一緒に消す」
  trashKinds.item(aiHiddenNoteTrashKind),
  projectTrashChoices.item(aiHiddenProjectTrashChoice),
  // 全ノートの画面（左のサイドバーの上の行・⌘K の「全ノートを開く」・離れる前の書きかけの確かめ）
  ...allViewContributions(allNotesView),
  // ⌘⇧. で一覧の隠しファイルを表示 / 隠す
  hiddenFilesCommand,
  // 新しいノート（既定のキーはなし）
  newNoteCommand,
  // その場所だけで効くキー（表のセル・Excel の表・題名の欄・選んだ行・整理の頼みの欄）
  ...keyItems(notesKeys),
  // アプリの根に置く物
  ...notesHosts.map((h) => appHosts.item(h)),
];
