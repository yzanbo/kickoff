import { useState } from "react";
import type { GitFileChange } from "@shared/git/types";
import { errorText, useQuery } from "@/foundation/ui/query";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { gitApi } from "@/features/git/ui/api";
import { CommitFilesPane } from "./CommitFilesPane";
import { compareTitle, pickDetailFile, type CompareTarget } from "./commitDetailModel";
import { DetailFileView } from "./DetailFileView";
import { HistoryViewRow } from "./HistoryViewRow";
import type { HistoryDetail } from "./useHistoryDetail";

/**
 * 比べる表示（履歴の下の詳細の代わりに出す）。上に何と何を比べているかの履歴の見方の行と ✕（onClose で元の詳細に戻る）、
 * 下に違うファイルの一覧と差分（コミットの「変更」と同じ部品）。作業場所と比べるときは version（Git の状態を取り直した）で読み直す。
 * 2 つのコミットを比べるときは「差分｜ファイル全体」も出す（ファイル全体は新しい方のときの中身）。作業場所と比べるときは出さない（新しい方はいまのファイルで、開けば見られるため）
 */
export function CompareView({
  projectId,
  compare,
  view,
  version,
  onClose,
}: {
  projectId: number;
  compare: CompareTarget;
  /** 右側の「差分｜ファイル全体」（コミットの詳細と同じものを続ける） */
  view: Pick<HistoryDetail, "view" | "setView">;
  version: number;
  onClose: () => void;
}) {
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
  // 読み込んだら、選んでいたファイルがまだ違っていればそのまま、なければ 1 つ目を選ぶ（パスだけ覚えて計算すると、消えて戻ったファイルへ勝手に移る）
  const [pickedFrom, setPickedFrom] = useState<typeof files>();
  if (pickedFrom !== files) {
    setPickedFrom(files);
    setFile(pickDetailFile(files, file?.path));
  }

  return (
    <div className="commit-view">
      <HistoryViewRow label="比べる" text={compareTitle(compare)} closeLabel="比べるのをやめる" onClose={onClose} />
      <ErrorText message={errorText(loaded.error)} className="code-search-message" />
      <CommitFilesPane files={files} file={file} onSelect={setFile} emptyText="違うファイルはありません。">
        {file && <DetailFileView projectId={projectId} file={file} view={view} fileAt={to} diff={{ compare: { from, to }, version: live }} />}
      </CommitFilesPane>
    </div>
  );
}
