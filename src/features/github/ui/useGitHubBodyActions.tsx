import { useMemo, type MouseEvent } from "react";
import { Copy } from "lucide-react";
import { GITHUB_DEFAULT_HOST, githubHostOfUrl } from "@shared/foundation/codeHost";
import type { GitHubLink } from "@shared/chat/types";
import type { GitHubIssueDetail } from "@shared/github/types";
import { selectionToMarkdown } from "@/foundation/ui/markdown/selectionMarkdown";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { HandOffItems } from "@/features/attachments/ui";
import { githubItemRef } from "./githubLinks";
import { linkOf, quotePrompt } from "./githubPrompt";

/** 右クリックで選んでいた文（Markdown に戻したものと、コピー用の文のまま） */
interface Picked {
  markdown: string;
  plain: string;
}

/** 選んだ範囲を含む GitHub の本文の要素（いくつかの本文にまたがるときは null） */
function htmlRootOf(range: Range): Element | null {
  const node = range.commonAncestorContainer;
  return (node instanceof Element ? node : node.parentElement)?.closest(".github-html") ?? null;
}

/**
 * 中身の本文・コメント（GitHubHtml）への操作（GitHubDetail の本文の入れ物に付ける）:
 * - リンクを押す: このリポジトリの issue・PR（「#12」など）なら Kickoff の中で開く（selectItem。いま見ている GitHub の画面・右の欄・全 GitHub の右で、
 *   そのものに切り替える）。ほかは外のブラウザ。⌘・Shift などを押しながらなら、このリポジトリのものも外のブラウザ（GitHub で見たいとき）
 * - 文を選んで右クリック: 「このチャットに追加」（右の欄ではその欄のチャット）・「ほかのチャットに追加 ▸」（最近動いたチャットから選ぶ。画面は移らない）で、
 *   どの issue・PR の文かを添えた引用を入力欄の後ろに足す（札にはしない。チャットは結び付けない）。コピーも。文を選んでいなければ何もしない
 */
export function useGitHubBodyActions(projectId: number, detail: GitHubIssueDetail, selectItem: (ref: Pick<GitHubLink, "kind" | "number">) => void) {
  const menu = useContextMenu<Picked>();
  const repo = linkOf(detail).repo;
  // ホストは中身の URL から（GitHub Enterprise ならそのホスト）
  const host = githubHostOfUrl(detail.item.url) ?? GITHUB_DEFAULT_HOST;

  // 入れ物の捕捉（onClickCapture）に付ける: 中の GitHubHtml はリンクを押すと既定の動きを止めて外のページの確認を開くので、それより先に見て、
  // このリポジトリの issue・PR なら既定の動きを止める（GitHubHtml は止まっているリンクを開かない）
  const onClickCapture = (e: MouseEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest?.("a[href]");
    if (!link?.closest(".github-html") || !e.currentTarget.contains(link)) return;
    const ref = githubItemRef(link.getAttribute("href") ?? "", repo, host);
    if (!ref) return;
    e.preventDefault();
    selectItem(ref);
  };

  const onContextMenu = (e: MouseEvent<HTMLElement>) => {
    // 書く欄（コメント・返信）の上は、入力欄のふつうのメニューに任せる
    if ((e.target as Element).closest?.("textarea, input")) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (!e.currentTarget.contains(range.commonAncestorContainer)) return;
    const plain = range.toString().trim();
    if (!plain) return;
    // 1 つの本文の中なら Markdown に戻す（リスト・コード・リンクを保つ）。本文をまたいだら文のまま
    const root = htmlRootOf(range);
    menu.open(e, { markdown: root ? selectionToMarkdown(range, root) : plain, plain });
  };

  const picked = menu.menu?.value;
  const element = menu.menu && picked && (
    <PopupMenu at={menu.menu.at} label="選んだ文" onClose={menu.close}>
      <div className="menu-label">選んだ文</div>
      <HandOffItems item={{ projectId, what: "選んだ文の引用", text: quotePrompt(detail, picked.markdown), hide: ["new", "child"] }} />
      <div className="menu-separator" role="separator" />
      <MenuItem onSelect={() => void navigator.clipboard.writeText(picked.plain)}>
        <Copy size={14} /> コピー
      </MenuItem>
    </PopupMenu>
  );

  // 本文の相対のリンクと、リポジトリの中のファイルの画像の読み先に使う（描くたびに作り直さない）
  const url = detail.item.url || null;
  const place = useMemo(() => ({ host, repo, projectId, url }), [host, repo, projectId, url]);
  return { onClickCapture, onContextMenu, menu: element, place };
}
