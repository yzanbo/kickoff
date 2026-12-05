# ターミナル（`features/terminal`）

内蔵ターミナル。画面で開くのは下のパネル（チャットパネルの下の欄）のタブだけで、そこから別ウィンドウに出せる。チャットの右の欄・ツールパネルには開かない（開くボタンは、欄の殻が `frame.terminals` を渡す下のパネルにだけ出る）。ほかにスマホからも始められる。メインプロセスの側は `src/foundation/desktop/CLAUDE.md`。

## 地図

- `core/sessions.ts`: シェルを動かす `TerminalSessions`（シェルは `core/shell.ts` の形。macOS の値は `core/macosShell.ts`）。出力と snapshot は `core/output.ts`、AI に読ませる API は `core/control.ts`（AI のツールは `core/tools.ts`・`aiTerminal.ts`。決まりは `src/features/chat/core/CLAUDE.md`）。
- `ui/`: `TerminalPane`（作る・つなぐは `terminalSession.ts`）・種類 `terminalTabKind.ts`・`api/terminals.ts`・`native.ts`・下の欄 `bottom/`。

## 決まり

- シェルはコアで動かす。ワークツリーの中なら `PORT` も渡す。
- 開くフォルダは `@shared/terminal/folder.ts` の `terminalFolderOf`（プロジェクトは本体、共通はホームフォルダ）。画面はホームの場所を知らないので印 `~`（`HOME_FOLDER`）を渡し、コア（`expandHome`）と外のターミナルを開くメインが展開する。共通のワークツリーは断る。
- 持ち主は画面（`wc:<ID>`。画面が消えたらメインが `closeOwnedBy`）か端末か `host`。持ち主を替えるルートは、シェルがなければ始めずに 404（終わったコマンドを流し直さない）。
- ルートは `@shared/terminal/contract.ts`。WebSocket（ターミナルだけ）は `attach` だけで、始めない。見るだけの端末の入力は捨て、打てるかは送るたびに読み直す。
- 下の欄（`bottom/`）の中身は、左のサイドバー・チャット・ツールパネルと同じ囲い（線・角・間は `--gutter`）に入れる。欄の上の境目の線は持たないので、ほかの囲いの下の余白は下の帯の上の `--gutter` だけ（1px を足さない）。幅 720px 以下は囲わない。
- ワークツリーを消すときは、その中のシェルを `stop`（理由と終わりを知らせ、SSE `terminals_stopped` でどのウィンドウのタブも閉じる = `ui/stoppedTabs.ts`。別ウィンドウは `PopoutTerminal` が自分を閉じる）。数える関数は作業場所の移動と同じものを `provideRunningTerminals`・`provideTerminals` の両方に渡す。
- 閉じる前に、シェルのほかに動いているコマンド（`runningCommand`。決まったコマンドのタブはシェルがある間ずっと）があれば聞く（`ui/confirmStop.ts`。タブの ×・⌘W と別ウィンドウの ✕・⌘W）。画面を読み込み直すとそのウィンドウのシェルは全部止まるので、メインが `countOwnedBy` で数えて先に聞く。
- ⌘ のないキーはシェルのもの（ショートカット・Esc に渡さない）。⌃`・⌃⇧` は capture の項目、⌃Tab・⌃⇧Tab・⌃1〜⌃9 は、どこでも効くキーに付いていれば殻が先に受ける（`terminalSession.ts` が `registerKeyPlaces` に `isShellSpareKey` で登録）。つなぐたびに `meta`（持ち主・名前）を知らせる（AI が名前で示す）。

## 落とし穴

- `open` はあればつなぎ直していまの画面（`snapshot`）を返す。snapshot は書き終えるのを待ってから取り、取る間の出力は返したあとに送る。
- つなぐまでの出力は最初の snapshot に入っているので画面は捨てる。画面に出す注意も snapshot に入れる。
- タブを別ウィンドウへ移す・戻すときは、受け取った側が `claimTerminal` で持ち主になってから渡した側を閉じる。
- テストは `core/routes.test.ts`（`core/testing/fakeTerminal.ts`）。
