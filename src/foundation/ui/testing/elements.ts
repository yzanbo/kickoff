// 部品が返した木から、中の部品を取り出す（DOM のない所で、部品に渡した物・押したときの動きを確かめる）
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";

/** 木の中の type の部品（DOM の要素ならタグの名前。上から順に。部品の中は描かないので、type より内側にあるものは出ない） */
export function elementsOf<P>(node: ReactNode, type: string | ((props: P) => ReactNode)): ReactElement<P>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return [];
    return child.type === type ? [child as ReactElement<P>] : elementsOf(child.props.children, type);
  });
}
