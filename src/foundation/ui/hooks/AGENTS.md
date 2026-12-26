# 共有の hook（`src/foundation/ui/hooks`）

effect を書く前に、ここで足りないか探す。使ってよい場面の決まりは `docs/work-rules.md` の「effect」。

## 一覧
- 時間: `useTimeout`（`ms` が null の間は止まる。`key` が変わったら数え直す）・`useNow`（いまの時刻）・`useDebouncedSearch`（打ち終わりを待って探す）
- 画面の要素: `useSizeObserver`（effect の中で見張るなら `observeSize`）・`useNearViewport`・`useOverflowCompact`・`useNarrowerThan`・`useFloating`・`useRenderFrame`（描くのは `kit/RenderFrameView`）
- ウィンドウ: `useWindowEvent`・`useWindowFocused`・`useOnline`・`useDismiss`（外を押した・Esc で閉じる）・`useModalDialog`
- 最新の値: `useLatest`（操作の関数・外の仕組みから読む）・`useLatestInto`（渡された箱に入れる）。effect の中だけで読むなら React の `useEffectEvent`
- 頼みと操作: `usePendingRequest`（ほかの画面からの頼みを、読み込みが済んでから当てる）・`useAction`・`useMultiSelect`
- 覚える: `useSetting`・`useFold`・`useFieldMemory`・`useNamedViews`・`useSavedDraft`
- 裏のタブ: `PageVisible`・`usePageVisible`

## 決まり
- `useOnMount` のような、何にでも使える hook は作らない（名前を変えた `useEffect` になる）。
- 足すのは、2 か所目で使うときか、片付け・数え直しを使う側に任せると間違えるとき。
- 隠した画面から戻ると effect は流れ直す。流れ直しても、書きかけや選んだものを戻さない形にする。
