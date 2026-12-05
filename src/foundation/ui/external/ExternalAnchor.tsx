import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { useLinkOpener } from "./LinkOpenerProvider";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target" | "rel" | "onClick" | "onAuxClick" | "onContextMenu"> & { href: string };

/**
 * アプリが作った外のページ（GitHub の URL など）へのリンク。押す（左・中クリック）と、確かめずに設定の開き先で開く（リンクを開く関数 `openLink` の出どころ app。⌘ で反対側）。
 * 右クリックはリンクのメニュー。既定の動き（ウィンドウの移動・新しいウィンドウの要求）は止める。本文に書かれたリンクには使わない（確認を通す Markdown のリンク）
 */
export function ExternalAnchor({ href, ...rest }: Props) {
  const link = useLinkOpener();
  const activate = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    link.open(e, href, "app");
  };
  return <a {...rest} href={href} rel="noreferrer" onClick={activate} onAuxClick={activate} onContextMenu={(e) => link.menu(e, href, "app")} />;
}
