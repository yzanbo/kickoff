// 開く範囲: 包んだ中の部品が開いたものを、いつもの受け手（本体の画面など）ではなく、範囲の開き方で開く。
// 部品は「これを開く」とだけ頼み（useOpen）、どこに開くかは包む側が決める。通知・⌘K・AI の頼みは部品を通らず open を直に呼ぶので、範囲は効かない
import { createContext, useContext } from "react";
import { open, type OpenOptions, type OpenTarget } from "./open";

export interface OpenScope {
  /** 開く所の名前（説明の文の「〜で開く」） */
  label: string;
  /** この行き先をこの範囲で受けるか（受けなければいつもの受け手。押す前の文言・メニューの項目もこれで決める） */
  accepts(target: OpenTarget): boolean;
  open(target: OpenTarget): void;
}

const OpenScopeContext = createContext<OpenScope | null>(null);

/** 中で開くものを value の範囲で受ける（範囲の中のリンクも受けるには、すぐ内側に LinkOpenerProvider を置き直す） */
export const OpenScopeProvider = OpenScopeContext.Provider;

/** いまの範囲（範囲の外なら null）。開くだけなら useOpen を使い、これは文言・メニューを変えるときに読む */
export const useOpenScope = (): OpenScope | null => useContext(OpenScopeContext);

/** 範囲の中の開き方: 受けない行き先と、置き場所（surface）を名指しした頼みは、いつもの open */
export function openWithin(scope: OpenScope | null): typeof open {
  if (scope === null) return open;
  return (target: OpenTarget, options: OpenOptions = {}) => {
    if (options.surface !== undefined || !scope.accepts(target)) return open(target, options);
    scope.open(target);
    return true;
  };
}

/** 行き先を開く関数（範囲の中ならその範囲で、外ならいつもの open） */
export function useOpen(): typeof open {
  const scope = useOpenScope();
  return openWithin(scope);
}

/** この行き先を受ける範囲の名前（受けない・範囲の外なら null）。説明の文を作るのに使う */
export const scopeLabelFor = (scope: OpenScope | null, target: OpenTarget): string | null => (scope?.accepts(target) ? scope.label : null);
