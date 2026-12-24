# 画面の土台（`src/foundation/ui`）

画面の部品と仕組み（2 つ以上の機能が使い、機能の言葉・型・クラス名を持たない）。CSS・Markdown は `styles/`・`markdown/` の AGENTS.md、App・起動・ステータスバーは `@/app/renderer/`。

## API の一覧
- `store/`: `createStore`・`createKeyedStore`・`createCell`・`createSignal`・`createRegistry`・`useController`（店はこれだけ）・`settings/appSettings`
- `query/`: `useQuery`（1 つの部品だけが読む値）。`api/`: `client(contract)`（呼び手は各機能の `ui/api.ts`・`ui/api/`。束ねない）・`serverApi`（接続の状態）・SSE の `useServerConnection`・`useServerEvent` / `onServerEvent`
- `storage/`: `defineSettings(機能, {…})`（機能の `ui/storage.ts`）・`useSetting`・`readSetting` / `writeSetting`・`writeSettingAfter`・`draftText`
- `navigation/`: ルーター `router`（`useRoute`）・`open`（部品は `openScope`）・別ウィンドウ `popout`・`popoutDock`・`openPopouts`・`windowId`・`windowPlace`・`windowBus`・`windowRequests`・`mainWindow`・`navigationHistory`
- `points.ts`: 拡張点 `definePoint`（入れるのは `@/app/renderer/registry.ts` だけ。部品は `lazyPart`）
- `kit/`: `IconButton`・`Popover`・`PopupMenu`・`ask`・`Dialog`・`Field` ほか・`StatusDot`・`Markdown`・`RenderBoundary`・`drag/`・`tabs/`・`UnsavedDraftNote`・`reveal`・`drawio/`
- `hooks/`: `useWindowEvent`・`useLatest`・`useSizeObserver`・`useNearViewport`・`useAction`・`useRovingList`・`useTree`・`useDragSize`・`useOverflowCompact`・`useNow`・`useFieldMemory`・`useNamedViews`・`useOpenRequest`・`usePendingRequest`・`useModalDialog`・`useRenderFrame`（`kit/RenderFrameView`）
- `lib/`（`keys`・`overlays`・`time`・`textFind`・`desktopApp`・`download`）・`document/`（`AGENTS.md`）・`workplace/`（`worktreeSource`・`listWorkplaceFiles`）・`external/`・`code/`（`useCodeMirror`・`CodeSelection`）・`markdown/`・`diff/`・`theme/`・`shell/`（`appHosts`・`openAppDialog`/`closeAppDialog`・`statusBarItems`・`draftCleanup`）・`testing/`

## 決まり
- 土台は機能・`app` を読まない。機能のものは拡張点か引数で受ける。
- サーバーのデータは店に集め、自動更新は `refreshAfterMaxAge`（props で 3 階層以上中継しない）。応答の値は `set` / `update` で反映し、失敗は `ApiError` のまま返す。
- 保存は `defineSettings` で宣言したキーだけ（`kickoff:<機能>:<名前>`）。名前や持ち主を変えたら `storedAs`（移したら `前の機能:名前`）でキーを残す。形を変えたら読む側も直す。
- window のイベントは `useWindowEvent`、大きさは `useSizeObserver`、時刻は `lib/time.ts`（`toLocaleTimeString` を直に呼ばない）、例外の文は `errorMessage`。
- 浮かぶもの・メニュー・ダイアログ・タブの列・木・並べ替えは `kit` を使い、骨組みを手書きしない（`<dialog>` は `useModalDialog`。書きかけの間は `closeOnBackdrop` を false・画面が替わっても残すなら `openDialog`）。頼まれて画面を替えるなら先に `revealPage`。説明は `data-tip`（title と重ねない）。空の画面は `EmptyState`（なぜ空かと次にできること）、取り直すは `RefreshButton`（⌘R の範囲は `refreshScopeProps`）。
- アイコンだけの操作には名前を付ける（`IconButton` の `label`）。選択肢の組は radiogroup、開閉は aria-expanded。同じ意味には同じ lucide のアイコン（表は `kit/icons.ts`）。
- アーカイブする・戻すは、いつも確認を出す。操作はいつも出すか右クリックに入れる。状態は出す・隠すでなく見た目で分ける。新しいチャットの入力欄に文をあらかじめ入れない。
- キーは決め打ちせず `ui/keys.ts` に宣言する（`commands/AGENTS.md`）。
- リンクは `external` の `openLink`（部品は `useLinkOpener`）を通す（外から来た文は確認・アプリの URL はそのまま。警告は毎回）。
- `useMemo`・`useCallback`・`memo` は書かない（残すなら `// 残す: 理由`）。

## 落とし穴
- `public/boot.js` は保存の読み方・骨組みの色と高さを写す。変えたら `bootScript.test.ts` を通す。
- React Compiler: 描く中で ref・外の値（`readSetting`・モジュールの変数・`Date.now()`→`useNow`）を読み書きしない。effect の依存を抑止コメントで減らさない（`useEffectEvent`）。hook の返す ref は分けて受ける。外すのは `"use no memo"`・理由・`react-compiler-skips.json` が揃うとき。
- 裏のタブは `Activity` の hidden で止め、残して隠す所は `PageVisible` で包む（中のダイアログも引っ込む）。隠すと effect が流れ直すので、外の値は `useSyncExternalStore` で読み、隠しても続ける仕事は殻に置く。
- memo した部品・`Markdown` へ描くたびに新しい値を渡さない。店の値は中身が同じなら同じ参照を返す。速く変わる値（書いている途中の返答）は state に入れない。
- 長い一覧は仮想スクロールか段階に分けて描き、行の DOM を読む前に `ensureAllRows()`。`content-visibility` で省いた行の中の位置を読まない。
- ドラッグ中の見た目は `startDragGhost` の `after` で変え（`dragstart` の中だと取り消される）、`done` で戻す（`onDragEnd` は使わない）。落とし先の印は `useOverMark`、端のスクロールは `dragAutoScroll.ts`。
- 戻る・進むは画面単位の履歴（`useHashRoute` が描く前に積む。たどるときは `replace`）。
- ページの ⌘F は `kit/usePageFind`（要素は `position: relative`。エディタの検索に任せるなら `native`）。チャットの中の検索は捕捉で先に受ける。
- 重いもの（Mermaid・図・色付け）は `useNearViewport` で手前から。色付けは Web Worker。
