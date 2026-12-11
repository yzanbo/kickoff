import "./GitHubPullChanges.css";
import { memo, useMemo, useRef, useState, type MouseEvent } from "react";
import { Copy, MessageSquare, MessageSquarePlus, PanelLeft } from "lucide-react";
import type { GitHubPullFile, GitHubReviewDraftComment, GitHubReviewThread } from "@shared/github/types";
import { githubApi } from "@/features/github/ui/api/github";
import { errorText, useQuery } from "@/foundation/ui/query";
import { useNarrowerThan } from "@/foundation/ui/hooks/useNarrowerThan";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import { UnifiedDiff } from "@/foundation/ui/diff/DiffTable";
import { useDiffHighlight } from "@/foundation/ui/diff/useDiffHighlight";
import { parseDiff } from "@/foundation/ui/diff/diffModel";
import { DiffStack, type StackFold } from "@/features/git/ui";
import { GitHubThread } from "./GitHubTimeline";
import { GitHubPullFileTree } from "./GitHubPullFileTree";
import { GitHubReviewBar, ReviewCommentEditor, ReviewDraftComment, useReviewDraft } from "./GitHubReview";
import { placeThreads, threadsAt } from "./pullThreads";
import { isTargetLine, reviewTargetAt, targetLabel, type ReviewTarget } from "./reviewLines";

/** これより多いファイルの PR は、初めはすべて畳んでおく（開いた分だけ差分を描く。木で押したファイルは開く） */
const OPEN_ALL_MAX = 20;
/** これより狭い欄では、左のファイルの木を出さない（差分の幅を残す） */
const TREE_MIN_WIDTH = 560;

/** ファイルの変わり方の名前（GitHub の status） */
const FILE_STATUS_LABELS: Record<string, string> = {
  added: "追加",
  removed: "削除",
  modified: "変更",
  renamed: "名前の変更",
  copied: "コピー",
  changed: "変更",
  unchanged: "変更なし",
};

/** レビューの行のコメント（ためたもの・書いている欄）の操作 */
interface ReviewHandlers {
  save: (target: ReviewTarget, body: string) => void;
  remove: (comment: GitHubReviewDraftComment) => void;
  cancel: () => void;
  /** 行のコメントの書きかけのキー（PR と行ごと） */
  draftKeyOf: (target: ReviewTarget) => string;
}

/**
 * 1 つのファイルの見出しと差分（差分の行の下にその行のスレッドと、ためたレビューの行のコメント・書いている欄、行の見つからないスレッドはファイルの下）。
 * drafts・composing はこのファイルの分だけ
 */
const PullFile = memo(function PullFile({
  file,
  threads,
  fold,
  drafts,
  composing,
  review,
}: {
  file: GitHubPullFile;
  threads: GitHubReviewThread[];
  fold: StackFold;
  drafts: GitHubReviewDraftComment[];
  composing: ReviewTarget | null;
  review: ReviewHandlers;
}) {
  const open = fold.override ?? fold.byDefault;
  const lines = useMemo(() => (open && file.patch ? parseDiff(file.patch) : []), [open, file.patch]);
  const placed = useMemo(() => placeThreads(threads, file.path, lines), [threads, file.path, lines]);
  const tokensOf = useDiffHighlight(lines, file.path, file.previous_path);
  const count = threads.filter((t) => t.path === file.path).length;
  const name = file.path.split("/").pop() ?? file.path;

  return (
    <section className="github-file" data-path={file.path}>
      <button type="button" className="github-file-head" aria-expanded={open} onClick={() => fold.set(!open)}>
        <Chevron open={open} />
        <FileIcon name={name} />
        <span className="github-file-path" data-tip={file.path}>
          {file.previous_path && <span className="muted">{file.previous_path} → </span>}
          {file.path}
        </span>
        <span className="github-file-status muted small">{FILE_STATUS_LABELS[file.status] ?? file.status}</span>
        {count > 0 && (
          <span className="github-file-threads muted small" aria-label={`行のスレッド ${count} 件`}>
            <MessageSquare size={12} aria-hidden />
            {count}
          </span>
        )}
        <span className="github-diffstat small">
          <span className="github-add">+{file.additions}</span> <span className="github-del">−{file.deletions}</span>
        </span>
      </button>
      {open && (
        <div className="diff-view github-file-diff">
          <div className="diff-body">
            {file.patch === null ? (
              <p className="muted small diff-message">大きすぎるか、バイナリのファイルなので、差分は GitHub で見てください。</p>
            ) : lines.length === 0 ? (
              <p className="muted small diff-message">中身の変更はありません（名前や権限だけの変更です）。</p>
            ) : (
              <UnifiedDiff
                lines={lines}
                tokensOf={tokensOf}
                after={(line) => {
                  const own = threadsAt(placed, line);
                  const mine = drafts.filter((d) => isTargetLine(line, d));
                  const editing = composing && isTargetLine(line, composing) ? composing : null;
                  return own.length === 0 && mine.length === 0 && !editing ? null : (
                    <tr className="github-diff-threads">
                      <td colSpan={3}>
                        {own.map((t) => (
                          <GitHubThread key={t.id} thread={t} inline />
                        ))}
                        {mine.map((d, i) => (
                          <ReviewDraftComment key={`${d.side}:${d.line}:${i}`} comment={d} onRemove={() => review.remove(d)} />
                        ))}
                        {editing && <ReviewCommentEditor target={editing} draftKey={review.draftKeyOf(editing)} onSave={(body) => review.save(editing, body)} onCancel={review.cancel} />}
                      </td>
                    </tr>
                  );
                }}
              />
            )}
          </div>
          {placed.rest.length > 0 && (
            <div className="github-file-rest">
              <p className="muted small">いまの差分にない行へのスレッド</p>
              {placed.rest.map((t) => (
                <GitHubThread key={t.id} thread={t} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
});

/**
 * PR の「変更」（左に変えたファイルの木、右にファイルごとの差分と行のスレッド）。差分は 1 列で、スレッドはその行の下に出す（GitHub と同じ）。
 * 木は変更の画面と同じ形で、押すとそのファイルの差分へ移る（畳んでいれば開く）。レビューの行の頭のボタンで閉じられ、狭い欄では出さない。
 * 差分の行（選べば行の範囲）を右クリックするとレビューの行のコメントを書け、ためておいて上のレビューの行（GitHubReviewBar）からまとめて送る。
 * version（PR の最新のコミット）が変わったら取り直す。ファイルが多ければ初めは畳んでおく
 */
export function GitHubPullChanges({
  projectId,
  number,
  threads,
  version,
  headSha,
  onChanged,
}: {
  projectId: number;
  number: number;
  threads: GitHubReviewThread[];
  version: string;
  headSha: string | null;
  onChanged: () => void;
}) {
  const loaded = useQuery(`${projectId}:${number}`, () => githubApi.githubPullFiles(projectId, number), { deps: [version] });
  // レビュー: ためた行のコメント（画面の保存）と、いま書いている行
  const [draft, setDraft] = useReviewDraft(projectId, number);
  const [composing, setComposing] = useState<ReviewTarget | null>(null);
  const menu = useContextMenu<{ target: ReviewTarget; copy: string }>();
  // 左のファイルの木（閉じたかは覚える。狭い欄では出さない）と、木で押したファイル
  const [treeHidden, setTreeHidden] = useSetting(storage.settings.filesTreeHidden);
  const { ref: layoutRef, ...layout } = useNarrowerThan<HTMLDivElement>(TREE_MIN_WIDTH);
  const main = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<{ path: string; at: number } | null>(null);
  const review = useMemo<ReviewHandlers>(
    () => ({
      save: (target, body) => {
        setDraft({ ...draft, comments: [...draft.comments, { ...target, body }] });
        setComposing(null);
      },
      remove: (comment) => setDraft({ ...draft, comments: draft.comments.filter((c) => c !== comment) }),
      cancel: () => setComposing(null),
      draftKeyOf: (t) => `${projectId}:pr:${number}:line:${t.side}:${t.start_line ?? ""}-${t.line}:${t.path}`,
    }),
    [draft, setDraft, projectId, number],
  );
  // 差分の行（選んでいれば選んだ行の範囲）を右クリック: その行にレビューのコメントを書く
  const onContextMenu = (e: MouseEvent<HTMLElement>) => {
    const selection = window.getSelection();
    const target = reviewTargetAt(e.target, selection);
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();
    menu.open(e, { target, copy: selection && !selection.isCollapsed ? selection.toString() : "" });
  };

  if (loaded.error) return <ErrorText message={errorText(loaded.error)} onRetry={() => void loaded.reload()} />;
  const data = loaded.data;
  if (!data) return <p className="muted small github-detail-loading">読み込み中…</p>;
  if (data.files.length === 0) return <p className="muted small">この PR には変更したファイルがありません。</p>;
  const showTree = !treeHidden && !layout.narrow;

  return (
    <div className="github-files" onContextMenu={onContextMenu}>
      <GitHubReviewBar
        projectId={projectId}
        number={number}
        headSha={headSha}
        onSent={onChanged}
        lead={
          !layout.narrow && (
            <IconButton icon={PanelLeft} iconSize={14} label={treeHidden ? "ファイルの木を出す" : "ファイルの木を閉じる"} aria-pressed={!treeHidden} onClick={() => setTreeHidden(!treeHidden)} />
          )
        }
      />
      <div ref={layoutRef} className="github-files-layout">
      {/* 木で押したファイルの差分へ移る（畳んでいれば開いてから） */}
      {showTree && <GitHubPullFileTree files={data.files} selected={picked?.path ?? null} onSelect={(path) => setPicked({ path, at: Date.now() })} />}
      <div ref={main} className="github-files-main">
      {data.files.length > OPEN_ALL_MAX && <p className="muted small">ファイルが多いので畳んでいます。見出し・左の木を押すと差分を開きます。</p>}
      <DiffStack
        files={data.files}
        scroller={main}
        focus={picked?.path}
        focusAt={picked?.at}
        pathAttr="data-path"
        openAllMax={OPEN_ALL_MAX}
        section={(f, fold) => (
          <PullFile
            file={f}
            threads={threads}
            fold={fold}
            drafts={draft.comments.filter((c) => c.path === f.path)}
            composing={composing?.path === f.path ? composing : null}
            review={review}
          />
        )}
      />
      {data.truncated && <p className="muted small">ファイルが多いので、初めの {data.files.length.toLocaleString()} 件までを出しています。続きは GitHub で見てください。</p>}
      </div>
      </div>
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="差分の行" onClose={menu.close}>
          <MenuItem onSelect={() => setComposing(menu.menu?.value.target ?? null)}>
            <MessageSquarePlus size={14} /> {targetLabel(menu.menu.value.target)}にレビューのコメントを書く
          </MenuItem>
          {menu.menu.value.copy && (
            <MenuItem onSelect={() => void navigator.clipboard.writeText(menu.menu?.value.copy ?? "")}>
              <Copy size={14} /> コピー
            </MenuItem>
          )}
        </PopupMenu>
      )}
    </div>
  );
}
