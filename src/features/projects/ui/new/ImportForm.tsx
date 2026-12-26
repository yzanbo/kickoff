import { useState, type FormEvent } from "react";
import { projectsApi } from "@/features/projects/ui/api/projects";
import { errorMessage } from "@shared/foundation/errors";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useQuery } from "@/foundation/ui/query";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { Field } from "@/foundation/ui/kit/Field";
import { FolderField } from "./FolderField";
import { InspectionPanel } from "./InspectionPanel";
import { noteDirBody, NoteDirField } from "./NoteDirField";
import { gitInitChoice, gitManagedNote } from "@/features/projects/ui/gitInitChoice";
import { GitInitField } from "@/features/projects/ui/GitInitField";
import { ProjectGroupField } from "@/features/projects/ui/groups/ProjectGroupField";
import type { FormProps } from "./NewProjectDialog";

export function ImportForm({ group, onCancel, onCreated }: FormProps) {
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [initGit, setInitGit] = useState(false);
  // ノートの保存先を手で決めた場所（null なら取り込むフォルダの名前から自動）
  const [noteDir, setNoteDir] = useState<string | null>(null);
  const { busy, error, run } = useAction<"submit">();
  const submitting = busy !== null;

  // フォルダが決まったら中身を点検する（入力中は少し待つ）
  const inspected = useQuery(folder.trim() ? ["ImportForm.inspect", folder] : null, () => projectsApi.inspectWorkspace(folder), { delay: 300 });
  const inspection = inspected.data;
  const inspecting = inspected.loading;
  // 点検が届いたら、名前を提案する（次の点検を待つ間は、前の提案を残す）
  const [suggestedFrom, setSuggestedFrom] = useState(inspection);
  if (suggestedFrom !== inspection) {
    setSuggestedFrom(inspection);
    if (inspection && !nameEdited) setName(inspection.suggested_name);
  }

  // フォルダを変えたら、git の管理の選択は初めに戻す
  const changeFolder = (next: string) => {
    if (next === folder) return;
    setFolder(next);
    setInitGit(false);
  };

  // git のリポジトリの中のフォルダも、そのまま取り込む（Git の操作はその中だけ。チェックすれば、このフォルダで別のリポジトリとして始める）
  const isSubfolder = Boolean(inspection?.is_git && inspection.git_root && inspection.git_root !== inspection.path);
  // git の管理を始めるかのボタン（git でない・コミットがない・リポジトリの中のフォルダ。初めは始めない）
  const gitChoice = inspection ? gitInitChoice(inspection) : null;
  const blocked = !inspection || !inspection.exists || !inspection.is_directory || Boolean(inspection.registered_project_id);
  // 自動で決めるノートのフォルダ名は、取り込むフォルダの名前
  const noteBase = !blocked ? (inspection.path.replace(/\/+$/, "").split("/").pop() ?? "") : "";

  const importProject = (e: FormEvent) => {
    e.preventDefault();
    if (!inspection) return;
    void run("submit", async () => onCreated(await projectsApi.importProject({ path: inspection.path, name, init_git: initGit, group_id: group.value, ...noteDirBody(noteBase, noteDir) })), { keepBusy: true });
  };

  return (
    <form className="dialog-form" onSubmit={importProject}>
      <FolderField label="取り込むフォルダ" value={folder} onChange={changeFolder} pickerTitle="取り込むフォルダを選択" autoFocus />

      {inspecting && <p className="muted small">フォルダを確認しています…</p>}
      {inspection && (
        <InspectionPanel info={inspection} isSubfolder={isSubfolder} />
      )}


      {/* git の管理: 始める / 始めない（初めは始めない）。もう git で管理されていれば、その旨だけ */}
      {inspection && !blocked && (gitChoice ? (
        <GitInitField on={gitChoice.on} off={gitChoice.off} value={initGit} onChange={setInitGit} help={gitChoice.help(initGit)} />
      ) : (
        <GitInitField on="" off="" value={false} onChange={setInitGit} managed={gitManagedNote(inspection)} />
      ))}

      <Field label="プロジェクト名">
        <input
          type="text"
          value={name}
          required
          maxLength={100}
          onChange={(e) => {
            setName(e.target.value);
            setNameEdited(true);
          }}
        />
      </Field>

      {inspection && !blocked && <NoteDirField base={noteBase} custom={noteDir} onCustom={setNoteDir} />}

      <ProjectGroupField {...group} />

      {/* 点検の失敗はいまのフォルダのものだけ（フォルダを直したら消える）。送るときの失敗と同じ所に出す */}
      <ErrorText message={error ?? (inspected.error ? errorMessage(inspected.error) : undefined)} />

      <DialogActions onCancel={onCancel} submit={{ label: "取り込む", busyLabel: "取り込み中…", busy: submitting, disabled: blocked || !name.trim() }} />
    </form>
  );
}
