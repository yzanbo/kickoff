// ノートの使用容量（設定の「ストレージ」。見るだけ）。同じフォルダを使うプロジェクトは 1 行にまとめる。
// AI に見せないノートは、名前を出さないために登録しない（保存先の残りとして「その他」の大きさに入る）
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProjectStore } from "@/features/projects/core/index";
import { MEASURE_COST, measurePlaces, storageRow, type StorageSource } from "@/features/storage/core/index";
import { realPathLoose } from "@/foundation/core/system/paths";
import { areaDirDecided, type NoteDirs } from "./noteDir";

export function noteStorageSource({ projects, dirs }: { projects: Pick<ProjectStore, "list" | "trashed">; dirs: Pick<NoteDirs, "dirsOf"> }): StorageSource {
  /** フォルダ（実体のパス）→ 使っているプロジェクトの名前。場所をまだ決めていないものは、フォルダがない */
  const places = (): Map<string, string[]> => {
    const trashed = new Set(projects.trashed().map((p) => p.id));
    const list = [...projects.list(), ...projects.trashed()].filter((p) => areaDirDecided(p, "notes"));
    const found = new Map<string, string[]>();
    dirs.dirsOf(list).forEach((dir, i) => {
      const real = realPathLoose(dir);
      found.set(real, [...(found.get(real) ?? []), nameOf(list[i], trashed.has(list[i].id))]);
    });
    return found;
  };
  return {
    id: "notes.folders",
    kind: "notes",
    cost: MEASURE_COST.large,
    ...measurePlaces(() => Object.fromEntries([...places().keys()].map((dir) => [dir, [dir]]))),
    list: (sizes) => ({ items: [...places()].flatMap(([dir, names]) => (sizes[dir]?.bytes === 0 ? [] : [storageRow(dir, names.join("、"), { facts: [dir] })])) }),
  };
}

const nameOf = (project: Project, trashed: boolean): string => {
  const name = isCommonProject(project) ? "共通のノート" : project.name;
  return trashed ? `${name}（ゴミ箱のプロジェクト）` : name;
};
