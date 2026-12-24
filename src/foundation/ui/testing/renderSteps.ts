// DOM のない所で部品を描き、中の要素を押した・書いたあとの HTML を見る（押すと自分の state で描き替わる部品。名前の欄に替わるかなど）
import assert from "node:assert/strict";
import { Children, createElement, isValidElement, type ComponentProps, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { keyInput } from "./keyInput";

/** 押す・書く要素と、中を描かずに props だけを見る部品 */
type Target = "button" | "input" | ComponentType<any>;

/** 木の中の、はじめの type の要素の props（中の部品は描かないので、木に直に書いた要素だけ） */
function propsOf<T extends Target>(node: ReactNode, type: T): ComponentProps<T> | null {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue;
    const found = child.type === type ? (child.props as ComponentProps<T>) : propsOf(child.props.children, type);
    if (found) return found;
  }
  return null;
}

/** 1 回の手順（find で、いま描いた木の要素の props を読む） */
type Step = (find: <T extends Target>(type: T) => ComponentProps<T>) => void;

/**
 * render（hooks を使う部品を直に呼ぶ）を描き、描くたびに steps を 1 つずつ当てて、終わりの HTML を返す。描いている間に変えた state は、React が
 * その場で描き直す（だから、終わりのほかの手順は state を変えるもの）。effect は動かない。wrap は部品を包む Provider
 */
export function renderSteps(render: () => ReactNode, steps: readonly Step[], wrap: (node: ReactNode) => ReactNode = (node) => node): string {
  const left = [...steps];
  const Probe = () => {
    const tree = render();
    left.shift()?.((type) => {
      const props = propsOf(tree, type);
      assert.ok(props, `<${typeof type === "string" ? type : type.name}> がありません`);
      return props;
    });
    return tree;
  };
  const html = renderToString(wrap(createElement(Probe)));
  assert.equal(left.length, 0, "手順が残っています（前の手順が state を変えていない）");
  return html;
}

/** 要素そのものにピントがあるときのキーの知らせ（既定の動きを止めたかは defaultPrevented） */
export function keyPress<E extends HTMLElement>(key: string): KeyboardEvent<E> {
  const target = {};
  let stopped = false;
  const e = {
    ...keyInput(key),
    target,
    currentTarget: target,
    preventDefault: () => void (e.defaultPrevented = true),
    stopPropagation: () => void (stopped = true),
    isPropagationStopped: () => stopped,
  };
  return e as unknown as KeyboardEvent<E>;
}
