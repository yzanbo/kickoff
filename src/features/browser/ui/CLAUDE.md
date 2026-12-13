# ブラウザの画面（`features/browser/ui`）

パネルのブラウザのタブと、⌘K のブラウザのタブの節。

## 地図
- ブラウザのタブ（`BrowserPane`。種類は `panel/tabKind.ts`・欄 `side`・`win` は `panel/browserSurfaces.ts`）・開く行き先 `openTargets.ts`（`open({ kind: "browser", projectId, url })`）・開発者ツールの重ね `devtoolsBox.ts`・webview のイベント `useWebviewEvents.ts`・AI 操作中の店 `agentBrowsing.ts`・キー `keys.ts`・`useBrowserKeys.ts`・メインへの頼み（IPC）は `native.ts`。
- ⌘K のブラウザのタブの節 `paletteSource.tsx`（計算 `browserPaletteModel.ts`）・ほかのウィンドウのタブを知らせ合う `windowTabs.ts`（受け手 `browserWindowTabsHost`）。

## 決まり
- ⌘K に出すのは、このウィンドウのプロジェクト（本体はツールバーのプロジェクト）のツールパネルのタブ（保存した欄を読む `useSavedSideTabs`。欄を持つウィンドウが変わるたびに書く）と、ブラウザの別ウィンドウのタブ（知らせ `browserWindowTabs` で集め、自分のタブも写しに入れる。閉じたウィンドウの分は消す）。別ウィンドウのタブのプロジェクトは欄の名前から引く（`projectOfPanel`）。
- ↵ はタブのある所で前に出す: ツールパネルなら頼み `browserTab`（`BrowserViewPage` が受ける）、別ウィンドウならそのウィンドウにタブを出させてから（知らせ `browserTabAct`。宛先はウィンドウの ID）`focusWindow`。
- ⌘↵ は、タブを持つウィンドウ（`ownsPanel`）に `popOutTab` を頼み、新しいウィンドウへ移す（タブの右クリックの「別ウィンドウで開く」と同じ）。
- 見せているタブは `useShownHere`（最近開いたものに数えない）。AI の browser_open で開いたタブは `byAi` で最近開いたものに載せる（`agentBrowser.ts`）。
