# タブの入れ物（`features/panel`）

どの欄も同じ `Panel` / `usePanel` で、違いは欄の項目と殻が渡す `frame` だけ（持ち主の機能が出す）。受け入れ: `docs/features/base.md`。

## 地図
- `ui/surface.ts`: 欄の API（`defineSurface`・`panelSurfaces`・`panelKey(欄, scope)`・`parsePanelKey`）。欄の一覧は `PANEL_SURFACE_IDS` が正
- `ui/kind.ts`: タブの種類の API（`defineTabKind`・`panelTabs`・`kindOf(tab)`）。作る関数 `ui/tabData.ts`。`ui/tabs/`: `TabPageFrame`・ドラッグ `useTabDrag`・`tabTransfer.ts`
- `ui/state/`: `panelReducer`・店 `panelStore.ts`・操作 `actions.ts`（`openTab`・`openInFocusedPane`・`mapTabs`）・閉じたタブの履歴 `closedTabs.ts`
- `ui/layout/`: ペインの木 `paneTree.ts`・`paneLayout.ts`・`paneGeometry.ts`・`tabDragOut.ts`
- `ui/TabBar`（並べ方は欄の `Strip`、既定 `PlainStrip`。見た目の並び `shownTabOrder`・`activeTabKeyOf`）・`ui/popout/`・`ui/openWith/`（開く場所 `terminalTargetOf`）
- 欄の殻: チャットのパネルと右の欄は `@/features/chatPanel/ui/`、ツールパネルは `@/features/projects/ui/toolPanel/`、下のパネルは `@/features/terminal/ui/bottom/`

## 決まり
- 欄ごとの違い（出す種類・Esc・ボタン・空の案内・「表示」・`alwaysOpen`）は欄の項目に集める。`usePanel(欄, scope)` に渡すのは 2 つだけ。欄の数を文書・コードに書かない。
- 種類ごとの違いは分岐させず種類の項目から `kindOf(tab)` で引く。panel は機能を読まない。種類を足すときは作る関数・別ウィンドウの種類・AI に返す説明（userView）も直す。
- 状態を変えるのは `panelReducer` だけ（後始末・保存は店）。配置はいつもタブにそろえる（`reconcileLayout`）。
- 木はタブのキーだけを指し、1 つのタブは 1 つのペインにだけある。最後の 1 つのペインは閉じない。
- 範囲がチャットの ID かは `typeof scope === "number"`。× と ⌘W は `closeTabAsButton`、閉じてよいかは `confirmTabClose`。
- ブラウザのタブはツールパネル（タスク関連ウィンドウの中はそこ）、ターミナルは下のパネルに開く。未保存は種類の `unsavedIn` で引く。
- 別ウィンドウの種類は持ち主の `ui/popoutKinds.ts` が登録し、メインを動かす操作は `windowBus.ts` で頼む（中身はウィンドウをまたげる値だけ）。

## 落とし穴
- `panelTabs` の登録は保存の読み戻しより前（登録の前に読むと種類が引けない）。
- `usePanel` は状態が同じ間は同じ物を返す。タブの中身には `panel.pageOps` を渡し、殻は `frame` を作り置く。
- 表示していないタブも hidden で残し、チャットは `Activity` で止め、`rests` の種類は `AWAKE_TABS` 件より古いと `resting`（外し方は中身）。タブの中身は中身の直下に置いて style で重ね、分けても作り直さない。
- 別ウィンドウへ移すタブは後始末なしで閉じる（`closeTab` の `keep`）。保存は欄の持ち主のウィンドウだけ。
- ドラッグ中だけ中身の上に透明の覆いを置く（webview の上でも落とせる）。落とす位置は `Strip` の `placeOf` で決め、`paneIndexOf` でペインの並びに直す。
- タブのキー（⌘W・⌘}・⌘{・⇧⌘T・別ウィンドウで開く）と Esc・⌘\ は、ピントのあるいちばん内側の欄だけが受ける（タブのキーは、ピントが消えたら最後に触った見えている欄）。外側の欄の CSS は子セレクタで内側に効かせない。
- ツールパネルと下のパネルは閉じても要素を残し、開閉中は開いた幅で切り取る。
- `frame.closeButton` は広げるボタンの右に置く（`fixed` では隠す）。
- ✕ で聞くウィンドウは `POPOUT_KINDS` の `asksBeforeClose`（メインが止める）。
- テスト: `ui/**/*.test.ts`。
