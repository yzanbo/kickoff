import { createContext, useContext, type ReactNode } from "react";
import { MarkdownLinkOpenerContext, type MarkdownLinkOpener } from "@/foundation/ui/markdown/markdownLinks";
import { useOpenScope, type OpenScope } from "@/foundation/ui/navigation/openScope";
import { openLink, pageWebLink, type LinkRequest } from "./linkOpen";
import { showLinkMenu } from "./LinkMenu";
import type { LinkOrigin } from "./linkDestination";

/** いま見ているプロジェクト（Kickoff のブラウザのタブを開く所。分からない画面では undefined） */
const LinkProjectContext = createContext<number | undefined>(undefined);

/** 押した知らせのうち、リンクを開くのに使う所（⌘・Ctrl を押しながらか） */
interface PressLike {
  metaKey: boolean;
  ctrlKey: boolean;
}

/** 右クリックの知らせのうち、リンクのメニューを開くのに使う所 */
interface MenuEventLike {
  clientX: number;
  clientY: number;
  preventDefault(): void;
  stopPropagation(): void;
}

/**
 * リンクを開く関数（openLink に、いま見ているプロジェクトを添える）。open は左・中クリック（⌘・Ctrl を押しながらなら反対側）、
 * menu は右クリック（まわりのメニューを出さず、リンクのメニューを出す）。origin は出どころ（text = 外から来た文で確認する / app = Kickoff が作った URL）。
 * openPage・pageMenu は HTML の文書（HtmlFrame の onLink・onLinkMenu）の中のリンク（外のサイトだけ。出どころ text）。
 * 開く範囲（scope）がブラウザを受けるなら、「Kickoff のブラウザ」はその範囲で開く
 */
export function linkOpenerFor(projectId: number | undefined, scope: OpenScope | null) {
  const placeOf = (url: string): Pick<LinkRequest, "projectId" | "openInKickoff"> => {
    if (projectId === undefined || !scope?.accepts({ kind: "browser", projectId, url })) return { projectId };
    return { projectId, openInKickoff: (to) => scope.open({ kind: "browser", projectId, url: to }) };
  };
  const open = (e: PressLike, url: string, origin: LinkOrigin, text?: string) => void openLink({ url, text, origin, invert: e.metaKey || e.ctrlKey, ...placeOf(url) });
  const menu = (e: MenuEventLike, url: string, origin: LinkOrigin, text?: string) => {
    e.preventDefault();
    e.stopPropagation();
    void showLinkMenu({ x: e.clientX, y: e.clientY }, { url, text, origin, ...placeOf(url) });
  };
  return {
    open,
    menu,
    openPage: (url: string, e: PressLike) => {
      const web = pageWebLink(url);
      if (web !== null) open(e, web, "text");
    },
    pageMenu: (url: string, at: { x: number; y: number }): boolean => {
      const web = pageWebLink(url);
      if (web !== null) void showLinkMenu(at, { url: web, origin: "text", ...placeOf(web) });
      return web !== null;
    },
  };
}

/** リンクを開く関数（linkOpenerFor。プロジェクトは LinkOpenerProvider が置いた、いま見ているもの。範囲は使う部品のいる所のもの） */
export const useLinkOpener = () => linkOpenerFor(useContext(LinkProjectContext), useOpenScope());

/**
 * Kickoff の中のリンクを、確認の画面と開き先の設定で開くようにする（App と別ウィンドウが置く）。projectId はいま見ているプロジェクト
 * （Kickoff のブラウザのタブを開く所。分からなければ外部のブラウザ）。Markdown の外部リンクは外から来た文（出どころ text）。
 * Markdown のリンクの関数はここで作るので、開く範囲で包む所は、範囲の中にもう 1 度これを置く
 */
export function LinkOpenerProvider({ projectId, children }: { projectId: number | undefined; children: ReactNode }) {
  const link = linkOpenerFor(projectId, useOpenScope());
  const opener: MarkdownLinkOpener = {
    open: (e, href, text) => link.open(e, href, "text", text),
    menu: (e, href, text) => link.menu(e, href, "text", text),
  };
  return (
    <LinkProjectContext.Provider value={projectId}>
      <MarkdownLinkOpenerContext.Provider value={opener}>{children}</MarkdownLinkOpenerContext.Provider>
    </LinkProjectContext.Provider>
  );
}
