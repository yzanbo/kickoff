import { useState } from "react";
import type { Project } from "@shared/projects/types";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { CreateForm } from "./CreateForm";
import { useProjectGroups } from "@/features/projects/ui/groups/store";
import { ImportForm } from "./ImportForm";
import type { NewProjectMode } from "./openNewProject";

interface Props {
  defaultParentDir: string;
  /** 名前の欄の初めの値 */
  initialName?: string;
  /** 初めに開く作り方（省けば新しく作る） */
  initialMode?: NewProjectMode;
  /** グループの欄の初めの値（省けば No Project Group） */
  initialGroupId?: number;
  onClose: () => void;
  onCreated: (project: Project) => void;
}

type Mode = NewProjectMode;

/** 新しいプロジェクト（新規作成 / 既存フォルダの取り込み。作り方を切り替えても、閉じるまでそれぞれの入力を残す） */
export function NewProjectDialog({ defaultParentDir, initialName, initialMode = "create", initialGroupId, onClose, onCreated }: Props) {
  const [mode, setMode] = useState<Mode>(initialMode);
  // グループは、作り方を切り替えても同じものを使う
  const [groupId, setGroupId] = useState<number | null>(initialGroupId ?? null);
  const { layout } = useProjectGroups();
  // 選んだあとで消されたグループは、入れていないものにする（欄の見た目と送る値をそろえる。送ると 404 で作れない）
  const group = { value: layout.groups.some((g) => g.id === groupId) ? groupId : null, onChange: setGroupId };
  // 入力の途中で閉じないよう、背景を押しても閉じない
  const { ref, close, dialogProps } = useModalDialog({ onClose, closeOnBackdrop: false });

  return (
    <dialog ref={ref} className="dialog floating" {...dialogProps}>
      <div className="dialog-body">
        <h2>新しいプロジェクト</h2>
        <Segmented<Mode>
          label="作り方"
          value={mode}
          onChange={setMode}
          options={[
            { value: "create", label: "新しく作る" },
            { value: "import", label: "既存のフォルダを取り込む" },
          ]}
        />
        {/* 2 つの作り方は、どちらも置いたまま隠すだけにする（切り替えても、ダイアログを閉じるまで書いたものを残す） */}
        <div hidden={mode !== "create"}>
          <CreateForm defaultParentDir={defaultParentDir} initialName={initialName} group={group} onCancel={close} onCreated={onCreated} />
        </div>
        <div hidden={mode !== "import"}>
          <ImportForm group={group} onCancel={close} onCreated={onCreated} />
        </div>
      </div>
    </dialog>
  );
}

export interface FormProps {
  /** 入れるグループ（null は No Project Group）と、その欄の変え方 */
  group: { value: number | null; onChange: (groupId: number | null) => void };
  onCancel: () => void;
  onCreated: (project: Project) => void;
}
