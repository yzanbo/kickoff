# ターミナルの画面（`features/terminal/ui`）

下のパネルのターミナルのタブ・ターミナルの別ウィンドウと、⌘K のターミナルの節。

## 地図
- `TerminalPane`（作る・つなぐは `terminalSession.ts`、中を探すのは `TerminalFindBar`）・種類 `terminalTabKind.ts`・`api/terminals.ts`・`native.ts`・下の欄 `bottom/`。
- ⌘K のターミナルの節 `paletteSource.tsx`（計算 `terminalPaletteModel.ts`）。

## 決まり
- ⌘K に出すのは、このウィンドウのプロジェクト（本体はツールバーのプロジェクト）のターミナル: このウィンドウが持つ下のパネルの欄（`ownsPanel`。プロジェクトと全プロジェクトの画面の欄）のタブと、ターミナルの別ウィンドウ（開いている別ウィンドウの行き先から）。この Mac のアプリの中だけ。名前はタブと同じ `terminalTitle`、右に場所と、決まったコマンドかフォルダの名前。
- ↵: 下のパネルなら panel の `showPanelTab`（欄が画面に出ていなければその欄の画面へ移ってから、欄を開いてタブを出す。下書きのタブと同じ）。別ウィンドウなら `focusWindow`。
- ⌘↵ は下のパネルのタブを `popOutTab` で別ウィンドウへ移す（シェルは止めない）。別ウィンドウのターミナルは 1 つだけなので、⌘↵ は ↵ と同じ。
- 見せているタブ・別ウィンドウは `useShownHere`（最近開いたものに数えない）。
