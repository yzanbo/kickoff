# 定型文（`features/snippets`）

よく送る指示を定型文として持ち、入力欄の枠の中の定型文の列から入れる・送る。受け入れの一覧: `docs/features/cht.md`。

## 地図
- `@shared/snippets/contract.ts`: ルート（一覧・作る・直す・並べ替える・消す）と SSE。範囲の計算は `snippets.ts`（`snippetsFor`・`scopeIncludes`・`normalizeScope`）
- `core/routes.ts`・`schemas.ts`・`core/db/snippets.ts`（表 `snippets` と `snippet_scopes`）・`core/tools.ts`（AI の `add_snippet`）
- `ui/store.ts`（全部を 1 つで読む）・`snippetActions.ts`・`api.ts`（`client(snippetContract)`）
- `ui/SnippetRow`（`composerSlots` の `topRow`・`menu` に `contributes.ts` が登録）・`SnippetManager`・`SnippetForm`・`SnippetScopeField`（定型文の列・設定・プロジェクトの設定で同じ部品）・`storage.ts`
- `ui/snippetFormRequest.ts`・`SnippetFormDialog`（知らせ `snippet_form` でダイアログを開く。`appHosts.ts`）
- `ui/paletteSource.tsx`: ⌘K の「定型文」の行（登録は `paletteSources.ts`）

## 決まり
- 追加・編集の書きかけは `formDraft`（定型文の ID か `new:<範囲>`）。保存・キャンセル・Esc・定型文を消したら消す。
- 範囲は `all_projects`（バッジ「すべて」）か、表 `snippet_scopes` の行（プロジェクトかプロジェクトのグループ。どれかに当たれば出す）。共通の id は「共通」= 共通のチャット。選択肢とバッジは `ui/snippetScopes.ts`。「共通」は共通のチャット・ノートの意味だけに使う。圧縮の前後に自動で送る指示は `features/compact`（ここに置かない）。
- プロジェクトを消しても・ゴミ箱でも定型文は残す。ゴミ箱のものは範囲に残して一覧・バッジから隠し（選んだものがゴミ箱だけなら定型文ごと隠す）、消したもの（グループも）は保存のときに外す。画面は `project_deleted` で範囲を変えない（ゴミ箱と見分けられない）。何も残らなければバッジ「使うプロジェクトなし」。
- グループを消す前に範囲を付け替えるか消す（`core/groupRemoval.ts`・`ui/groupDeleteChoice.ts` を projects に登録）。確かめに出していない定型文を消すことになれば 409。
- AI の `add_snippet` は保存しない。知らせ `snippet_form` でメインのウィンドウが新規の書きかけに入れてダイアログを開き、利用者が「追加」を押す（別の書きかけがあれば聞く）。承認カードは出さない。
- 操作の応答は店に入れ、知らせを待たない。並べ替え（管理の ↑↓・定型文の列のピルのドラッグ `useReorder`）は見えている行だけを動かし、見えないものの位置は変えない（`snippetActions.ts` の `reorderShown`）。
- ⌘K の行は、⌘K を開いたときに見ていたチャットのプロジェクトで使う定型文だけ（チャットを見ていなければ出さない）。選ぶと、開いたときのキャレットの位置に入れる（composer の `caretInserter`。閉じるとキャレットが動くため。送らない・最近開いたものに載せない）。
- 定型文の列を出すかは `rowHidden` 1 つ（キーは `snippets:bar-hidden`。どこで切り替えても同じ値）。ダイアログは背景を押しても閉じない（書きかけを消さない）。

## 落とし穴
- 「すぐ送る」は入力欄の文を残し、定型文だけを composer の送る関数で送る（作業中なら送信待ち）。
- 作る・直すは表 2 つを書くので、知らせは範囲を書いたあとに 1 回だけ出す（`core/db/snippets.ts` の `writeQuietly`）。
- テスト: `core/routes.test.ts`・`core/groupRemoval.test.ts`・`core/tools.test.ts`・`ui/store.test.ts`・`ui/snippetScopes.test.ts`・`ui/snippetDraft.test.ts`・`@shared/snippets/snippets.test.ts`。
