import { useCallback, useLayoutEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { MarkdownFileLinksContext, type MarkdownFileLinks } from "@/foundation/ui/markdown/markdownFileLinks";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { ChatFileLinksContext, openByClick, type ChatFileLinks, type ChatFileSource } from "@/features/chat/ui";
import { FileMenu } from "./FileMenu";
import { fileLinkPlaceOf, fileMenuPlaces, type FileLinkPlace } from "./linkPlace";
import { createFileLookup, remarkFileLinks, type FileRef } from "./fileRefs";
import type { FileLinkSource } from "./useFileLinks";

/** 押したときの開き方の呼び名（リンクの説明） */
const CLICK_PLACE: Record<FileLinkPlace, string> = { side: "右の欄", window: "別ウィンドウ", toolPanel: "ツールパネルのファイル" };

/**
 * チャットのパネルの中で、返答のファイルのパス（Markdown）・ターンの変更カード・ツールの行・右の欄の変更を、押して開けるようにする。
 * 右クリックのメニュー（FileMenu）はここで 1 つだけ描く。
 * 返答の Markdown に渡すもの（MarkdownFileLinksContext）は、作業場所が同じ間は同じ物にする: remark の差し込みは作業場所のフォルダだけで
 * パスらしい文字に印を付け、開けるかはリンクがファイルの一覧を引き当てる関数（createFileLookup）からパスごとに選んで読む
 * （作業が終わるたびに一覧を取り直しても、すべての返答を解析し直さない）
 */
export function FileLinksProvider({ source, children }: { source: ChatFileSource | undefined; children: ReactNode }) {
  // リンクの元は files が作ったもの（useFileLinks・fileLinksFor）だけ
  const value = source as FileLinkSource | undefined;
  const menu = useContextMenu<FileRef>();
  // 返答の Markdown を描き直させないよう、メニューを開く関数は同じものにする（中身はいつも最新）
  const openMenu = useLatest(menu.open);
  const showMenu = useCallback((e: MouseEvent, ref: FileRef) => openMenu.current(e, ref), [openMenu]);
  const links = useMemo<ChatFileLinks | undefined>(() => (value ? { root: value.index.root, side: value.side, open: value.open, openInEditor: value.openInEditor, openChanges: value.openChanges, showMenu } : undefined), [value, showMenu]);
  // ファイルの一覧を引き当てる関数。一覧はこの描き直しのうちに入れ（同じ描き直しで描くリンクが読む）、知らせは描いたあとに出す（memo して描き直らないリンクのため）
  const [store] = useState(createFileLookup);
  const index = value?.index;
  store.replace(index);
  useLayoutEffect(() => store.notify(), [store, index]);
  // 押したときは、いまの開き方を使う（下の値を一覧の取り直しで作り直さないため）
  const latest = useLatest(links);
  const root = index?.root;
  const side = links?.side ?? false;
  // ツールパネルのファイルに開けるか（共通のチャットは openInEditor が null）
  const toolPanelFiles = value ? value.openInEditor !== null : true;
  const markdown = useMemo<MarkdownFileLinks | undefined>(
    () =>
      root === undefined
        ? undefined
        : {
            remarkPlugin: [remarkFileLinks, root],
            resolve: store.resolve,
            subscribe: store.subscribe,
            open: (e, path, line) => {
              if (latest.current) openByClick(latest.current, e, { path, ...(line ? { line } : {}) });
            },
            menu: (e, path, line) => latest.current?.showMenu(e, { path, ...(line ? { line } : {}) }),
            title: (path, line) => `${path}${line ? `（${line} 行目）` : ""} を${CLICK_PLACE[fileLinkPlaceOf({ side, toolPanelFiles })]}で開く（${toolPanelFiles ? "⌘クリックでツールパネルのファイル・右クリックでほかの開き方" : "右クリックでパスのコピーなど"}）`,
          },
    [root, side, toolPanelFiles, store, latest],
  );
  return (
    <ChatFileLinksContext.Provider value={links}>
      <MarkdownFileLinksContext.Provider value={markdown}>{children}</MarkdownFileLinksContext.Provider>
      {links && menu.menu && <FileMenu at={menu.menu.at} file={menu.menu.value} links={links} places={fileMenuPlaces({ side, toolPanelFiles })} onClose={menu.close} />}
    </ChatFileLinksContext.Provider>
  );
}
