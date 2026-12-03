import type { GitFileChange } from "@shared/git/types";
import { errorText, useQuery } from "@/foundation/ui/query";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useNarrowerThan } from "@/foundation/ui/hooks/useNarrowerThan";
import { SPLIT_MIN_WIDTH } from "@/foundation/ui/diff/DiffTable";
import { cx } from "@/foundation/ui/lib/cx";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { ReadOnlyCode } from "@/features/files/ui";
import { gitApi } from "@/features/git/ui/api";
import { COMMIT_DETAIL_VIEW_LABELS, COMMIT_DETAIL_VIEWS, fileAtMessage, type CommitDetailView } from "./commitDetailModel";
import { shortHash } from "./commitMenuModel";

/** 詳細の右側の「差分｜ファイル全体」の切り替え（差分・ファイル全体どちらの見出しにも置く） */
export function DetailViewToggle({ value, onChange }: { value: CommitDetailView; onChange: (view: CommitDetailView) => void }) {
  return <Segmented look="toggle" label="差分とファイル全体の切り替え" value={value} onChange={onChange} options={COMMIT_DETAIL_VIEWS.map((v) => ({ value: v, label: COMMIT_DETAIL_VIEW_LABELS[v] }))} />;
}

/**
 * そのコミットのときのファイルの中身全体を、読むだけで出す（詳細の「ファイル全体」。見出しは差分の見出しと同じ並び）。
 * そのコミットにない（消した）・バイナリ・大きいファイルは、中身の代わりにそのことを出す
 */
export function CommitFileAtView({ projectId, hash, file, view, onViewChange }: { projectId: number; hash: string; file: GitFileChange; view: CommitDetailView; onViewChange: (view: CommitDetailView) => void }) {
  const target = useWorkplace(projectId);
  const at = workplaceKey(target);
  const loaded = useQuery([at, hash, file.path], () => {
    const input = workdirInput(target, { path: file.path });
    return gitApi("GET /api/projects/:projectId/git/commits/:hash/file", { params: { ...input.params, hash }, query: input.query });
  });
  const got = loaded.data;
  const message = got ? fileAtMessage(got) : null;
  // 狭い欄では見出しを折り返す（差分の見出しと同じ幅で。DiffView）
  const { ref, narrow } = useNarrowerThan<HTMLDivElement>(SPLIT_MIN_WIDTH);

  return (
    <div ref={ref} className={cx("diff-view", narrow && "diff-narrow")}>
      <header className="diff-head bar">
        <span className="diff-path" title={file.path}>
          {file.path}
        </span>
        <span className="diff-state">そのコミットのときの中身・{shortHash(hash)}</span>
        <span className="spacer" />
        <DetailViewToggle value={view} onChange={onViewChange} />
      </header>
      <div className="diff-body">
        {loaded.error ? (
          <ErrorText message={errorText(loaded.error)} className="diff-message" />
        ) : !got ? (
          <p className="muted small diff-message">読み込み中…</p>
        ) : message ? (
          <p className="muted small diff-message">{message}</p>
        ) : (
          <ReadOnlyCode path={file.path} content={got.content} wrap />
        )}
      </div>
    </div>
  );
}
