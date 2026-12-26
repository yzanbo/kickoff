import type { Project } from "@shared/projects/types";
import { notesApi } from "@/features/notes/ui/api";
import { useQuery } from "@/foundation/ui/query";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import { InspectionList, noteOverlapLines, useProjects } from "@/features/projects/ui";

/**
 * ノートフォルダがほかのプロジェクト（except を除く）と同じなら知らせる（被っていても使える。新しいプロジェクトのダイアログ・基本情報・プロジェクトの設定のノート）。
 * 比べるのはコア（~ とリンクを解く）。入力中は少し待ち、プロジェクトの一覧・設定の親フォルダが変わったら調べ直す
 */
export function NoteOverlapNotice({ dir, except }: { dir: string | undefined; except?: number }) {
  return <InspectionList className="overlap-notice" items={noteOverlapLines(useNoteDirUsers(dir, except))} />;
}

function useNoteDirUsers(dir: string | undefined, except?: number): Project[] {
  const { projects, projectsById } = useProjects();
  const root = useAppSettings().data?.notes_dir;
  const target = dir?.trim() ?? "";
  // 答えを決めるもの（各プロジェクトのノートのフォルダ）だけを、調べ直すきっかけにする。
  // 場所が空のときも空の答えを読む（読まないと、次の場所を調べる間、空にする前の場所の答えが出る）
  const owners = projects.map((p) => [p.id, p.note_dir, p.note_folder]);
  const users = useQuery(["noteDirUsers", target, except], async () => (target ? (await notesApi("GET /api/notes/users", { query: { path: target, except } })).project_ids : []), {
    deps: [owners, root],
    delay: 300,
    keepPrevious: true,
  });
  if (!target || users.error || !users.data) return [];
  return users.data.flatMap((id) => projectsById.get(id) ?? []);
}
