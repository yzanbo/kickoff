import { X } from "lucide-react";
import { useEffect, useState } from "react";
import type { GitFileChange } from "@shared/git/types";
import { errorText, useQuery } from "@/foundation/ui/query";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { DiffView } from "@/features/git/ui/DiffView";
import { gitApi } from "@/features/git/ui/api";
import { CommitFilesPane } from "./CommitFilesPane";
import { compareTitle, pickDetailFile, type CompareTarget } from "./commitDetailModel";

/**
 * 比べる表示（履歴の下の詳細の代わりに出す）。上に何と何を比べているかの帯と ✕（onClose で元の詳細に戻る）、
 * 下に違うファイルの一覧と差分（コミットの「変更」と同じ部品）。作業場所と比べるときは version（Git の状態を取り直した）で読み直す
 */
export function CompareView({ projectId, compare, version, onClose }: { projectId: number; compare: CompareTarget; version: number; onClose: () => void }) {
  const target = useWorkplace(projectId);
  const at = workplaceKey(target);
  const from = compare.from.hash;
  const to = compare.to?.hash ?? null;
  // いまの作業場所と比べる間は、手元が変わるたびに読み直す（コミットどうしは変わらないので読み直さない）
  const live = to === null ? version : 0;
  const loaded = useQuery(
    [at, from, to],
    () => gitApi("GET /api/projects/:projectId/git/compare", workdirInput(target, { from, ...(to ? { to } : {}) })),
    { deps: [live] },
  );
  const files = loaded.data?.files;
  const [file, setFile] = useState<GitFileChange>();
  // 読み込んだら、選んでいたファイルがまだ違っていればそのまま、なければ 1 つ目を選ぶ
  useEffect(() => setFile((prev) => pickDetailFile(files, prev?.path)), [files]);

  return (
    <div className="commit-view">
      <header className="commit-line bar">
        <span className="history-band-label">比べる</span>
        <span className="commit-line-subject" title={compareTitle(compare)}>
          {compareTitle(compare)}
        </span>
        <IconButton icon={X} label="比べるのをやめる" iconSize={14} onClick={onClose} />
      </header>
      <ErrorText message={errorText(loaded.error)} className="code-search-message" />
      <CommitFilesPane files={files} file={file} onSelect={setFile} emptyText="違うファイルはありません。">
        {file && <DiffView projectId={projectId} file={file} staged={false} version={live} compare={{ from, to }} />}
      </CommitFilesPane>
    </div>
  );
}
