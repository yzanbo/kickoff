# 画面の土台（`src/foundation/ui`）

機能の言葉を持たない画面の部品と仕組み（2 つ以上の機能が使い、機能の型・クラス名を持たない）。機能のものは `src/features/<機能>/ui`、CSS は `styles/CLAUDE.md`、App・起動・下の帯は `@/app/renderer/`。

## API の一覧
- `store/`: `createStore`・`createKeyedStore`・`createCell`・`createSignal`・`createRegistry`・`useController`（店はこれだけ）・`settings/appSettings`
- `query/`: `useQuery`（1 つの部品だけが読む値）。`api/`: `client(contract)`（呼び手は各機能の `ui/api.ts`・`ui/api/`。束ねない）・`serverApi`（接続の状態）・SSE の接続 `useServerConnection`・`useServerEvent` / `onServerEvent`
- `storage/`: `defineSettings(機能, {…})`（各機能の `ui/storage.ts`）・`useSetting`・`readSetting` / `writeSetting`・`draftText`
- `navigation/`: ルーター `router`（`useRoute`）・開く `open`・別ウィンドウ `popout`・`popoutDock`・`openPopouts`・ウィンドウの ID `windowId`・ウィンドウ間 `windowBus`・履歴 `navigationHistory`
- `points.ts`: 拡張点 `definePoint`（入れるのは `@/app/renderer/registry.ts` だけ。部品は `lazyPart`）
- `kit/`: `IconButton`・`Popover`・`PopupMenu`・`ask`・`Dialog`・`Field` ほか・`StatusDot`・`Markdown`・`RenderBoundary`・`drag/`・`tabs/`・`UnsavedDraftNote`・draw.io の図 `drawio/`
- `hooks/`: `useWindowEvent`・`useLatest`・`useSizeObserver`・`useNearViewport`・`useAction`・`useRovingList`・`useTree`・`useDragSize`・`useOverflowCompact`・`useTicker`・`useFieldMemory`・`useOpenRequest`・閉じた枠で 1 回描く `useRenderFrame`（`kit/RenderFrameView`）
- `lib/`（`keys`・`time`・`textFind`・`desktopApp`・`download`）・`document/`（`useDocument`）・`workplace/`（ワークツリーの API `worktreeSource`・ファイルの一覧 `listWorkplaceFiles` は持ち主が登録）・`external/`・`code/`（`useCodeMirror`）・`markdown/`・`diff/`・`theme/`・`shell/`（`appHosts`・`openAppDialog`・`footerItems`・片付け `draftCleanup`）・`testing/`

## 決まり
- 土台は機能・`app` を読まない。機能のものが要るときは拡張点か引数で受ける。
- サーバーのデータは店に集め、自動更新は `refreshAfterMaxAge`（props で 3 段以上中継しない）。応答の値は `set` / `update` で反映し、失敗は `ApiError` のまま返す。
- 保存は `defineSettings` で宣言したキーだけ（`kickoff:<機能>:<名前>`）。部品にキーの文字列を書かない。ID を含むものは `ids: true`。値の形を変えたら読む側（`public/boot.js` など）も同じコミットで直す。
- window のイベントは `useWindowEvent`、大きさは `useSizeObserver`（要素ごとに Observer を作らない）、時刻は `lib/time.ts`（`toLocaleTimeString` を直に呼ばない）、例外の文は `errorMessage`。
- 浮かぶもの・メニュー・ダイアログ・タブの列・木・並べ替えは `kit` を使う（骨組みを手書きしない）。説明は `data-tip`（title と重ねない）。空の画面は `EmptyState`（なぜ空かと次にできること）。
- アイコンだけの操作には名前を付ける（`IconButton` の `label`）。選択肢の組は radiogroup、開閉は aria-expanded。同じ意味には同じ lucide のアイコン（表は `kit/icons.ts`）。
- アーカイブする・戻すは、いつも確認ダイアログを出す。操作はいつも出すか右クリックに入れる。状態は出す・隠すでなく見た目で分ける。新しいチャットの入力欄に文をあらかじめ入れない。
- キーは決め打ちせず `ui/keys.ts` に宣言し、判定 `matchKeyOf` と表示 `useCommandKeys` が同じ宣言を読む（`commands/CLAUDE.md`）。
- リンクは `external` の `openLink`（部品は `useLinkOpener`）を通す（外から来た文は確認・アプリの URL はそのまま。警告は毎回）。
- 手書きの `useMemo`・`useCallback`・`memo` は書かない（残すなら `// 残す: 理由`）。

## 落とし穴
- `public/boot.js` は保存の読み方・骨組みの色と高さを写す。変えたら `@/app/renderer/bootScript.test.ts` を通す。
- React Compiler: 描く中で ref・外の値（`readSetting`・モジュールの変数）を読み書きしない。effect の依存を抑止コメントで減らさない（`useEffectEvent`）。hook が返した ref は分けて受ける。外すのは `"use no memo"` と理由と `react-compiler-skips.json` の 3 つが揃うときだけ。
- 裏のタブは `Activity` の hidden で止める。隠すと effect が流れ直すので、外の値は `useSyncExternalStore` で読み、隠しても続ける仕事は殻に置く。
- memo した部品・`Markdown` へ描くたびに新しい値を渡さない。店の値は中身が同じなら同じ参照を返す。速く変わる値（書いている途中の返答）は state に入れない。
- 長い一覧は仮想スクロールか段階に分けて描き、行の DOM を読む前に `ensureAllRows()`。`content-visibility` で省いた行の中の位置を読まない。
- ドラッグ中の見た目を変える state は `startDragGhost` の `after` で（`dragstart` の中で描き直すと取り消される）。端のスクロールは `dragAutoScroll.ts`。
- 戻る・進むは画面単位の履歴（`useHashRoute` が描く前に積む。たどるときは `replace`）。動けない方向は無効にする。
- ページの ⌘F は `kit/usePageFind`（要素は `position: relative`。エディタの検索に任せるなら `native`）。チャットの中の検索は捕捉で先に受ける。
- Markdown の読み方・中の HTML は `markdown/CLAUDE.md`。
- 重いもの（Mermaid・図・色付け）は `useNearViewport` で手前から。色付けは Web Worker。
- テスト: `store/`・`storage/`・`navigation/`・`markdown/` の `*.test.ts`。偽の時計は `createFakeScheduler`。
