import { Pencil } from "lucide-react";
import type { ReactNode } from "react";
import type { GitDiff, GitFileChange } from "@shared/git/types";
import { GIT_CHANGE_LABELS } from "@shared/git/labels";
import { errorText, useQuery } from "@/foundation/ui/query";
import { useNarrowerThan } from "@/foundation/ui/hooks/useNarrowerThan";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { DiffLayoutToggle, useDiffLayout } from "@/foundation/ui/diff/DiffLayoutToggle";
import { parseDiff } from "@/foundation/ui/diff/diffModel";
import { SPLIT_MIN_WIDTH, SplitDiff, UnifiedDiff } from "@/foundation/ui/diff/DiffTable";
import { useDiffHighlight } from "@/foundation/ui/diff/useDiffHighlight";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { gitApi } from "./api";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { cx } from "@/foundation/ui/lib/cx";

/** 読み込んだ差分（まだ読み込んでいなければ undefined） */
export type LoadedDiff = { diff: GitDiff | undefined; error: string | undefined } | undefined;
/** 比べる両端のコミット（履歴の「比べる」。to が null ならいまの作業場所） */
export interface DiffCompare {
  from: string;
  to: string | null;
}

/**
 * 1 つのファイルの差分を読む（作業場所は WorkplaceProvider。version が変わったら取り直し、取り直している間は前の差分を出しておく。
 * 同じファイルのとき・ちらつかないように）。active: false なら読まない。onLoad は読めたら差分、読めなかったら undefined で呼ぶ
 */
export function useFileDiff({
  projectId,
  file,
  staged,
  version,
  commit,
  compare,
  active = true,
  onLoad,
}: {
  projectId: number;
  file: GitFileChange;
  staged: boolean;
  version: number;
  commit?: string;
  compare?: DiffCompare;
  active?: boolean;
  onLoad?: (diff: GitDiff | undefined) => void;
}): LoadedDiff {
  const target = useWorkplace(projectId);
  const at = workplaceKey(target);
  const side = compare ? `${compare.from}..${compare.to ?? "work"}` : (commit ?? (staged ? "staged" : "unstaged"));
  const key = `${at}:${side}:${file.path}:${file.old_path ?? ""}`;
  const load = (signal: AbortSignal) =>
    (compare
      ? gitApi("GET /api/projects/:projectId/git/compare/diff", workdirInput(target, { from: compare.from, ...(compare.to ? { to: compare.to } : {}), path: file.path, old: file.old_path }))
      : commit
      ? gitApi("GET /api/projects/:projectId/git/commits/:hash/diff", { params: { ...workdirInput(target).params, hash: commit }, query: workdirInput(target, { path: file.path, old: file.old_path }).query })
      : gitApi("GET /api/projects/:projectId/git/diff", workdirInput(target, { path: file.path, old: file.old_path, staged }))
    ).then(
      (diff) => (onLoad?.(diff), diff),
      (e: unknown) => {
        // 取り下げた（取り直した・なくなった）ときは前の差分のまま
        if (!signal.aborted) onLoad?.(undefined);
        throw e;
      },
    );
  const loaded = useQuery(key, load, { deps: [version], enabled: active });
  return loaded.loaded ? { diff: loaded.data, error: errorText(loaded.error) } : undefined;
}

/** 見出しに出す、どこの差分か（コミットの短い番号・比べる両端・ステージ済みか） */
function diffSideLabel({ commit, compare, staged }: { commit?: string; compare?: DiffCompare; staged: boolean }): string {
  if (compare) return `${compare.from.slice(0, 7)} → ${compare.to ? compare.to.slice(0, 7) : "いま"}`;
  if (commit) return commit.slice(0, 7);
  return staged ? "ステージ済み" : "未ステージ";
}

/**
 * 選んだファイルの差分。VS Code と同じく左右に並べて出し、git diff と同じ 1 列にもできる（選んだ方を覚えておく）。
 * version が変わったら（変更の一覧を取り直したら）、差分も取り直す
 */
export function DiffView({
  projectId,
  file,
  staged,
  version,
  onEdit,
  commit,
  compare,
  bare = false,
  source,
  headerExtra,
}: {
  projectId: number;
  file: GitFileChange;
  staged: boolean;
  version: number;
  /** いまのファイルを編集する（消したファイルでは渡さない） */
  onEdit?: () => void;
  /** コミットでの差分を出すとき（履歴から開いたとき）。staged は使わない */
  commit?: string;
  /** 比べたときの差分を出すとき（履歴の「比べる」）。staged・commit は使わない */
  compare?: DiffCompare;
  /** 見出し（パス・状態・編集・表示のしかた）を出さない（右の欄の「変更」のように、見出しを外で並べるとき） */
  bare?: boolean;
  /** 読み込み済みの差分（useFileDiff。外で読んでいるときは、ここでは読まない） */
  source?: LoadedDiff;
  /** 見出しの表示のしかたの前に足すもの（履歴の「差分｜ファイル全体」） */
  headerExtra?: ReactNode;
}) {
  const layout = useDiffLayout();
  // 左右に並べる設定でも、2 つ並べると読めない狭い欄（チャットの画面の右の欄など）では 1 列で出す（設定は変えない）。
  // 見出しも、狭い欄ではパス・状態・切り替えが 1 行に入らず潰れるので折り返す（diff-narrow）
  const { ref, narrow } = useNarrowerThan<HTMLDivElement>(SPLIT_MIN_WIDTH);
  const shown = layout === "split" && narrow ? "unified" : layout;
  const own = useFileDiff({ projectId, file, staged, version, commit, compare, active: source === undefined });
  const current = source ?? own;
  const diff = current?.diff;
  const lines = diff ? parseDiff(diff.diff) : [];
  const tokensOf = useDiffHighlight(lines, file.path, file.old_path);

  return (
    <div ref={ref} className={cx("diff-view", narrow && "diff-narrow")}>
      {!bare && (
      <header className="diff-head bar">
        <span className="diff-path" title={file.path}>
          {file.old_path && <span className="muted">{file.old_path} → </span>}
          {file.path}
        </span>
        <span className="diff-state">
          {GIT_CHANGE_LABELS[file.kind]}・{diffSideLabel({ commit, compare, staged })}
        </span>
        <span className="spacer" />
        {onEdit && (
          <button className="btn" data-size="sm" title="いまのファイルを編集する" onClick={onEdit}>
            <Pencil size={13} aria-hidden /> 編集
          </button>
        )}
        {headerExtra}
        <DiffLayoutToggle />
      </header>
      )}
      <div className="diff-body">
        {!current ? (
          <p className="muted small diff-message">読み込み中…</p>
        ) : current.error ? (
          <ErrorText message={current.error} className="diff-message" />
        ) : current.diff?.binary ? (
          <p className="muted small diff-message">バイナリのファイルなので、差分は表示できません。</p>
        ) : lines.length === 0 ? (
          <p className="muted small diff-message">中身の変更はありません（名前や権限だけの変更です）。</p>
        ) : shown === "split" ? (
          <SplitDiff lines={lines} tokensOf={tokensOf} />
        ) : (
          <UnifiedDiff lines={lines} tokensOf={tokensOf} />
        )}
        {current?.diff?.truncated && <p className="muted small diff-message">大きいため、途中までを表示しています。</p>}
      </div>
    </div>
  );
}
