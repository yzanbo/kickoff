import { Folder, FolderPlus } from "lucide-react";
import { useState } from "react";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { askNewGroupName, groupsApi } from "@/features/groups/ui";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { InlineName } from "@/foundation/ui/kit/InlineName";

/** プロジェクトのボードの操作の行の「整える」の「チャットのグループを作成」（名前を聞くダイアログで作る） */
export function GroupCreateToolButton({ projectId }: { projectId: number }) {
  const create = async () => {
    const name = await askNewGroupName();
    if (name) await groupsApi.createGroup(projectId, name).catch(reportFailure("チャットのグループを作成できませんでした"));
  };
  return (
    <button className="btn" data-size="sm" aria-label="チャットのグループを作成" title="チャットのグループを作成" onClick={() => void create()}>
      <FolderPlus size={13} aria-hidden /> <span className="btn-label">チャットのグループを作成</span>
    </button>
  );
}

/**
 * 全プロジェクトのボード（列: グループ。ボード・リストとも）の、プロジェクトのレーンの見出しの「チャットのグループを作成」（プロジェクト名の右）。
 * 押すとその場で名前の入力欄になり、決めるとそのプロジェクトにグループを作る（レーンの中のいちばん下・いちばん右に置くと、グループの多いプロジェクトで探しにくいため）
 */
export function LaneGroupCreate({ projectId }: { projectId: number }) {
  const [creating, setCreating] = useState(false);
  const { error, guard } = useAction();
  return (
    <span className="lane-group-create">
      {creating ? (
        <>
          <Folder size={13} className="muted" aria-hidden />
          <InlineName
            placeholder="グループ名（例: コードレビュー）"
            onSubmit={(name) => {
              setCreating(false);
              void guard(() => groupsApi.createGroup(projectId, name));
            }}
            onCancel={() => setCreating(false)}
          />
        </>
      ) : (
        <button type="button" className="lane-group-add" onClick={() => setCreating(true)}>
          <FolderPlus size={13} /> チャットのグループを作成
        </button>
      )}
      <ErrorText message={error} />
    </span>
  );
}
