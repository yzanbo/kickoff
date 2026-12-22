// files が拡張点に出すもの（app/renderer/registry.ts が入れる）: ファイルのタブの種類（と AI に返す説明）・ファイルの右のタブの欄と、ファイルの行き先、プロジェクトの画面のファイル・検索、⌘⇧F、
// 会話の中のファイルのリンク・作業場所のファイルの一覧を読む関数・その場所だけで効くキー（keys.ts）・ショートカットの一覧に載せるエディタの専用のキー（monacoKeyList.ts）・
// ⌘K の「ファイル」の節（paletteSources.ts）・控えの片付け（appHosts.ts）・AI のツールが開いたファイル・差分を最近開いたものに載せる形（filePaletteModel.ts）
import { keyItems, placesOf } from "@/foundation/ui/commands";
import { openTargets } from "@/foundation/ui/navigation/open";
import { panelSurfaces, panelTabs } from "@/features/panel/ui";
import { fileTarget } from "./openTargets";
import { projectFileTabKind } from "./fileTabKinds";
import { fileSurface } from "./fileSurface";
import { toolViewContributions, viewRecentRef } from "@/features/projects/ui";
import { filesView, searchView } from "./projectViews";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { filePopout } from "./popoutKinds";
import { codeSearchCommand } from "./codeSearchFocus";
import { aiOpenRecents, chatFileLinks } from "@/features/chat/ui";
import { filesChatFileLinks } from "./links/chatFileLinksPort";
import { describeTab, editorView, userViewTabs } from "@/features/userView/ui";
import { workplaceFilesSources } from "@/foundation/ui/workplace/workplaceFiles";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { appHosts } from "@/foundation/ui/shell/points";
import { filesApi } from "./api";
import { filesHosts } from "./appHosts";
import { filesKeys } from "./keys";
import { editorKeyLists, settingsItems } from "@/features/settings/ui";
import { fileOpenItem } from "./settings/appSettings";
import { paletteSources } from "@/features/palette/ui";
import { filePaletteSource } from "./paletteSources";
import { aiOpenedFileRecent } from "./filePaletteModel";

export const contributes = [
  panelTabs.item(projectFileTabKind),
  userViewTabs.item(describeTab("projectFile", (t) => editorView(t.projectId, t.path, t.worktree ?? null, t.line))),
  panelSurfaces.item(fileSurface),
  openTargets.item(fileTarget),
  ...toolViewContributions(filesView),
  ...toolViewContributions(searchView),
  popoutKinds.item(filePopout),
  codeSearchCommand,
  chatFileLinks.item(filesChatFileLinks),
  workplaceFilesSources.item({ files: (target) => filesApi("GET /api/projects/:projectId/files", workdirInput(target)) }),
  ...filesHosts.map((h) => appHosts.item(h)),
  ...keyItems(filesKeys),
  // Monaco は重いので、ショートカットの節を開いたときに読み込む
  editorKeyLists.item({ id: "monaco", label: "ファイルのエディタ", places: placesOf(filesKeys.find), order: 0, load: () => import("./monacoKeyList").then((m) => m.monacoKeyRows()) }),
  paletteSources.item(filePaletteSource),
  // ファイルを指さない差分は「変更」の画面（持ち主は git）
  aiOpenRecents.item({ recent: (request) => aiOpenedFileRecent(request, (projectId) => viewRecentRef(projectId, "changes")) }),
  settingsItems.item(fileOpenItem),
];
