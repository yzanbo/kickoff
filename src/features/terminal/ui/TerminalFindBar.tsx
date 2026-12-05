import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useFindOptions } from "@/foundation/ui/hooks/useFindOptions";
import { FindField, findCountText } from "@/foundation/ui/kit/FindField";
import { findPattern } from "@/foundation/ui/lib/textFind";
import type { AppliedTheme } from "@/foundation/ui/theme/appliedTheme";
import { TERMINAL_MATCHES_LIMIT, type TerminalSession } from "./terminalSession";
import { terminalFindColors } from "./terminalTheme";

/** 数と何番目か（index は 0 から。上限を超えた先の一致を選んでいるときは -1） */
interface Found {
  index: number;
  count: number;
}

/**
 * ターミナルの中を探す欄（ページの中を探すキー page.find。既定 ⌘F）。ほかの検索の欄と同じ部品（FindField）を、ターミナルの右上に浮かせる。
 * 探す・印・移るは xterm の検索の部品（session.search）に任せる。打つたび・探し方を変えるたびに、いまの一致がまだ合えばそのまま、
 * なければいちばん下（新しい出力）から上へ探す。Enter / ↓ で次（下）、Shift+Enter / ↑ で前（上）、Esc で閉じてターミナルに戻る
 * （ターミナルの中の Esc はシェルのもの）。session は描く中で読まない（作るのは部品の外の createTerminalSession）
 */
export function TerminalFindBar({ session, theme, focusSignal, onClose }: { session: () => TerminalSession | undefined; theme: AppliedTheme; focusSignal: number; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const { options, toggle } = useFindOptions();
  const [found, setFound] = useState<Found | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pattern = findPattern(query, options);
  const invalid = pattern !== null && "error" in pattern;

  // 数と何番目か（印を付けて探すたびに届く）。閉じたら印を外す（選んだ一致はコピーできるよう残す）
  const subscribe = useEffectEvent(() => {
    const search = session()?.search;
    const sub = search?.onDidChangeResults(({ resultIndex, resultCount }) => setFound({ index: resultIndex, count: resultCount }));
    return () => {
      sub?.dispose();
      search?.clearDecorations();
    };
  });
  useEffect(() => subscribe(), []);

  /** 探す（step: 0 = いまの一致がまだ合えばそのまま・なければ下から上へ、1 = 次（下）、-1 = 前（上）） */
  const find = (step: 0 | 1 | -1) => {
    const search = session()?.search;
    if (!search) return;
    if (!query || invalid) {
      search.clearDecorations();
      setFound(null);
      return;
    }
    // 印の色はいまのテーマで（xterm は不透明な色だけを受ける）
    const searchOptions = { caseSensitive: options.caseSensitive, wholeWord: options.wholeWord, regex: options.regex, decorations: terminalFindColors() };
    try {
      // 前の語の覚えを消すと、xterm の部品は選んでいる一致の位置から合わせ直す（探し方を変えても、いまの一致から動かない）
      if (step === 0) search.clearDecorations();
      if (step === 1) search.findNext(query, searchOptions);
      else search.findPrevious(query, searchOptions);
    } catch {
      // 正規表現の読み方の違いで xterm だけが読めない
      search.clearDecorations();
      setFound({ index: -1, count: 0 });
    }
  };

  const research = useEffectEvent(() => find(0));
  useEffect(() => {
    research();
  }, [query, options.caseSensitive, options.wholeWord, options.regex, theme]);

  // 開いたとき・もう一度 ⌘F を押したとき: 欄にピントを置いて、打った文を選ぶ
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(id);
  }, [focusSignal]);

  const total = found?.count ?? 0;
  return (
    <FindField
      inputRef={inputRef}
      value={query}
      onChange={setQuery}
      placeholder="このターミナルを検索"
      invalid={invalid}
      options={options}
      onToggleOption={toggle}
      count={findCountText({ invalid, query, total, current: found && found.index >= 0 ? found.index : null, capped: total >= TERMINAL_MATCHES_LIMIT })}
      canStep={total > 0}
      onStep={find}
      onClose={onClose}
      className="terminal-find"
    />
  );
}
