import "./BrowserFind.css";
import type { WebviewTag } from "electron";
import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { FindField, findCountText } from "@/foundation/ui/kit/FindField";
import { registerPageFind } from "@/foundation/ui/kit/pageFind";

/**
 * ページの中を探す（page.find。既定 ⌘F）でこのタブの検索の欄を開く。ページの中で押したキーは、ページが使わなければメニューから戻って
 * webview の要素で押したキーとして届く（shell/appMenu.ts）ので、ページの外と同じく runPageFind で開く
 */
export function useBrowserFind({ paneRef, view, visible, tabKey }: {
  paneRef: RefObject<HTMLDivElement | null>;
  view: WebviewTag | null;
  visible: boolean;
  tabKey: string | null;
}) {
  const [focusSignal, setFocusSignal] = useState(0);
  const open = useCallback(() => setFocusSignal((n) => n + 1), []);

  useEffect(() => {
    if (!visible) {
      setFocusSignal(0);
      return;
    }
    const pane = paneRef.current;
    if (!pane || !view) return;
    // タブの名前のボタンにピントがあるときも、そのタブのブラウザで開く
    return registerPageFind(pane, open, {
      related: (target) => tabKey !== null && target.closest<HTMLElement>(".panel-tab.active[data-browser-tab-key]")?.dataset.browserTabKey === tabKey,
    });
  }, [paneRef, view, visible, tabKey, open]);

  const field = visible && view && focusSignal > 0 ? (
    <BrowserFindField
      view={view}
      focusSignal={focusSignal}
      onClose={() => {
        setFocusSignal(0);
        view.focus();
      }}
    />
  ) : null;
  return { open, field };
}

/** ページの DOM は外の画面から読まず、Chromium のページ内検索に任せる */
function BrowserFindField({ view, focusSignal, onClose }: { view: WebviewTag; focusSignal: number; onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const requestId = useRef<number | null>(null);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Electron.FoundInPageResult | null>(null);

  // 検索を閉じたあとに遅れて届いた知らせも無視する
  const clear = useCallback(() => {
    const searching = requestId.current !== null;
    requestId.current = null;
    if (searching && view.isConnected) view.stopFindInPage("clearSelection");
  }, [view]);
  const search = (text: string, newSession: boolean, forward = true) => {
    try {
      // Electron の findNext は、名前に反して「新しい検索を始める」の指定
      requestId.current = view.findInPage(text, { findNext: newSession, forward });
    } catch {
      // 準備前に入力した文は dom-ready で探し直す
      requestId.current = null;
    }
  };
  const searchLoadedPage = useEffectEvent(() => {
    if (query) search(query, true);
  });

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);

  useEffect(() => {
    const found = ({ result }: Electron.FoundInPageEvent) => {
      if (result.requestId === requestId.current && result.finalUpdate) setResult(result);
    };
    const reset = () => {
      requestId.current = null;
      setResult(null);
    };
    const loaded = () => searchLoadedPage();
    view.addEventListener("found-in-page", found);
    view.addEventListener("did-navigate", reset);
    view.addEventListener("dom-ready", loaded);
    return () => {
      view.removeEventListener("found-in-page", found);
      view.removeEventListener("did-navigate", reset);
      view.removeEventListener("dom-ready", loaded);
      clear();
    };
  }, [view, clear]);

  return (
    <FindField
      className="browser-find"
      inputRef={inputRef}
      value={query}
      onChange={(text) => {
        setQuery(text);
        setResult(null);
        if (text) search(text, true);
        else clear();
      }}
      placeholder="このページを検索"
      invalid={false}
      count={result ? findCountText({
        invalid: false, query, total: result.matches, current: result.activeMatchOrdinal > 0 ? result.activeMatchOrdinal - 1 : null,
      }) : ""}
      canStep={(result?.matches ?? 0) > 0}
      onStep={(step) => {
        if (result && result.matches > 0) search(query, false, step > 0);
      }}
      onClose={onClose}
    />
  );
}
