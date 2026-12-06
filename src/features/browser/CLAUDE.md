# 埋め込みブラウザ（`features/browser`）

パネルのブラウザのタブ（webview）と、AI がそのタブを開く・読む・操作するツール。

## 地図

- `desktop/`: メインの部品 `browserDesktop`（`index.ts`）。webview の守り `hardenWebviews`・`isOurWebview`（`browser.ts`）・開発者ツール・拡張・AI の操作 `agent/`（登録簿・画面への頼み・ページの操作）。
- `core/`: AI のブラウザのツール（`tools.ts`。最後に使ったタブはチャットごと）・タブを表に出す `browserReveal.ts`・「ブラウザ」の節の contributor（`turnParts.ts`。リンクを開く場所と外部のブラウザの名前・開き方 `open -a` を送るたびに設定から読む）。
- `ui/`: ブラウザのタブ（`BrowserPane`。種類は `panel/tabKind.ts`・欄 `side`・`win` は `panel/browserSurfaces.ts`）・開く行き先 `openTargets.ts`（`open({ kind: "browser", projectId, url })`）・開発者ツールの重ね `devtoolsBox.ts`・webview のイベント `useWebviewEvents.ts`・AI 操作中の店 `agentBrowsing.ts`・キー `keys.ts`・`useBrowserKeys.ts`・`window.kickoff` は `native.ts`。

## 決まり

- ページは信頼しない外部のもの。本体と切り離したセッション（`persist:kickoff-browser`。メインでも強制）で開き、`hardenWebviews` はウィンドウを作る前に登録する。入力欄の文は検索・チャットに渡さない。
- 操作は頼んできた画面の中の webview に限る（`isOurWebview`）。
- webview の中の新しいウィンドウは `openPopupsExternally` が既定のブラウザで開く（http(s) だけ。アプリのウィンドウは開かないので、webview の分はここで持つ）。
- AI が使うタブは作業ごとに初めの 1 回だけ表に出す（`core/browserReveal.ts`）。キーボードのピントは動かさない。
- タブの中のキー（`ui/keys.ts`。⌘L・⌘[ ⌘]・⌘T）は、ふつうのブラウザと同じ意味にし、同じキーのどこでも効く操作より先に受ける（戻れない・進めないときもキーを使い切り、Kickoff の画面を前に戻さない）。ページが使ったキーはページのまま。
- ブラウザの別ウィンドウでは、タブの中身の外（どこにもピントがない）で押したタブのキーも、見ているタブで受ける（`useBrowserWindowKeys`）。

## 落とし穴

- 開発者ツールは webview の中に出さず、埋め込みブラウザのセッションの WebContents に出す。どこに出したかは画面が持つ（Electron の知らせは遅れる）。
- 開発者ツールの重ねた表示は HTML より上に描く。メニュー・ダイアログが重なる間は撮った絵に替える（`devtoolsBox.ts`）。
- ページにピントがあると画面の keydown に届かない（ピントは webview の要素にある）。ページが使わなかったキーはアプリのメニューから届く。ページで効かせる ⌘R・⇧⌘R・⌥⌘I はメニューの項目で受け、ピントがこのタブの中のときだけ動く（⌥⌘I は、ウィンドウの中のページにピントがなければメインが Kickoff の開発者ツールを開く）。
- ページが使わなかったほかのキーは、webview の要素で押したキーとして画面に戻る（`shell/appMenu.ts`）。⌘F もページが先で、ページが使わなければ `BrowserFind` が開く。タブを閉じるキー・⇧⌘W・⌘Q だけは、ページより先にメインが受ける（ページに取られると閉じられない）。
- テスト: `core/*.test.ts`・`desktop/*.test.ts`・`ui/**/*.test.ts`。
