import "./TurnChanges.css";
import { ChevronRight, FileDiff } from "lucide-react";
import { baseName } from "@/foundation/ui/lib/format";
import { LazyDetails } from "@/foundation/ui/kit/LazyDetails";
import { PathParts } from "@/foundation/ui/kit/PathParts";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import type { FileChange } from "./turnFileChanges";
import { openByClick, openKey, useChatFileLinks, useTimelineOpen } from "@/features/chat/ui";

/** 足した行・消した行（＋12 −3）。書き直しは消した行が分からないので足した行だけ */
function ChangeCounts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="turn-change-counts">
      {added > 0 && <span className="turn-change-add">+{added}</span>}
      {removed > 0 && <span className="turn-change-del">−{removed}</span>}
    </span>
  );
}

/**
 * ターンの変更カード: その作業で変えたファイルの数と、足した・消した行の合計。開くとファイルの一覧で、
 * 押すと設定の開き先でそのファイルを開く（コミットしていない変更があれば差分、なければ中身。⌘クリックはツールパネルのファイル・右クリックでほかの開き方）。
 * 見出しの「差分を見る」は、設定の開き先（ツールパネルの「変更」か変更の別ウィンドウ）を、この作業で変えた最初のファイルの位置で開く。作業場所の外のファイル・一覧が読めないときは、押せない行にする
 */
export function TurnChanges({ files, chatId, resultId }: { files: FileChange[]; chatId: number; resultId: number }) {
  // 開閉は流れの見え方の店（キーは作業の終わりの記録 ID）
  const [open, setOpen] = useTimelineOpen(chatId, openKey.turnChanges(resultId));
  const links = useChatFileLinks();
  const added = files.reduce((n, f) => n + f.added, 0);
  const removed = files.reduce((n, f) => n + f.removed, 0);
  const root = links ? `${links.root}/` : undefined;
  const relOf = (path: string) => (root && path.startsWith(root) ? path.slice(root.length) : undefined);
  // 作業場所の中で変えた最初のファイル（見出しの「差分を見る」で、その位置へ移る）
  const first = files.map((f) => relOf(f.path)).find((p) => p !== undefined);
  return (
    // ファイルの一覧は、初めて開いたときに作る
    <LazyDetails
      className="turn-changes"
      open={open}
      onOpenChange={setOpen}
      summary={
        <summary className="fold-summary">
          <ChevronRight size={13} className="tool-chevron" />
          <span>{files.length} 個のファイルを変更</span>
          <ChangeCounts added={added} removed={removed} />
          {links && links.place && first && (
            <button
              type="button"
              className="link-button turn-changes-diff"
              title={
                links.place === "window"
                  ? "この作業の変更を、別ウィンドウで見ます（変えた最初のファイルの位置へ）"
                  : "この作業の変更を、ツールパネルの「変更」で見ます（変えた最初のファイルの位置へ）"
              }
              onClick={(e) => {
                // 見出しの開閉はしない
                e.preventDefault();
                links.openChanges(first);
              }}
            >
              <FileDiff size={12} aria-hidden /> 差分を見る
            </button>
          )}
        </summary>
      }
    >
      {() => (
        <ul>
          {files.map((f) => {
            const rel = relOf(f.path);
            const body = (
              <>
                <FileIcon name={baseName(f.path)} />
                {/* フォルダは作業場所からの相対（作業場所の外なら絶対パスのまま） */}
                <PathParts path={rel ?? f.path} nameClass="turn-change-name" dirClass="turn-change-dir" />
                {f.write && <span className="turn-change-tag">{f.write === "created" ? "新規" : "書き直し"}</span>}
                <ChangeCounts added={f.added} removed={f.removed} />
              </>
            );
            return (
              <li key={f.path}>
                {links && rel ? (
                  <button
                    type="button"
                    className="turn-change-file"
                    title={
                      links.place
                        ? `${rel} を${links.place === "window" ? "別ウィンドウ" : "ツールパネル"}で開く（変わっていれば差分。${links.openInEditor ? "⌘クリックでツールパネルのファイル・右クリックでほかの開き方" : "右クリックでパスのコピーなど"}）`
                        : `${rel}（右クリックでパスのコピーなど）`
                    }
                    onClick={(e) => openByClick(links, e, { path: rel })}
                    onContextMenu={(e) => links.showMenu(e, { path: rel })}
                  >
                    {body}
                  </button>
                ) : (
                  <span className="turn-change-file" title={f.path}>
                    {body}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </LazyDetails>
  );
}
