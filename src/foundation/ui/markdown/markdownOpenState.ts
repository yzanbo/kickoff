// たたむ部分（details）の開閉を、部品の外に覚える仕組み。チャットの画面を作り直しても（休ませたタブに戻った）開閉を戻すため、
// 入れ物（チャットの返答）が見え方の店を渡す。渡さなければ部品の中の state だけで持つ（ノートのプレビューなど）
import { createContext } from "react";
import type { Element, ElementContent } from "hast";

/** 開閉を覚える所。key は detailsKeyOf（ブロックの番号と中身）、toggled は既定（open 属性）から開け閉めを変えたか */
export interface MarkdownOpenState {
  toggled(key: string): boolean;
  setToggled(key: string, toggled: boolean): void;
}

export const MarkdownOpenStateContext = createContext<MarkdownOpenState | null>(null);

/** 描いているブロックの番号（Markdown がブロックごとに包む。同じ文のブロックは覚えから同じ要素を引くので、番号は要素の外から渡す） */
export const MarkdownBlockIndexContext = createContext(0);

/**
 * たたむ部分の見分け: ブロックの番号と、中の文の短いハッシュ（FNV-1a）。読み取りの木に位置がないので中身で見分ける
 * （同じブロックに中身まで同じたたみがあれば開閉を共にするが、壊れはしない）
 */
export function detailsKeyOf(block: number, node: Element | undefined): string {
  let hash = 0x811c9dc5;
  const visit = (n: ElementContent | Element) => {
    if (n.type === "text") {
      for (let i = 0; i < n.value.length; i++) hash = Math.imul(hash ^ n.value.charCodeAt(i), 0x01000193);
    } else if (n.type === "element") n.children.forEach(visit);
  };
  if (node) visit(node);
  return `${block}:${(hash >>> 0).toString(36)}`;
}
