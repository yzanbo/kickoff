import type { DatabaseSync } from "node:sqlite";
import type { IconCrop } from "@shared/projects/icon";

/** 保存したアイコンの画像（印の PNG・元の画像・切り抜きの範囲） */
export interface StoredProjectIcon {
  image: Uint8Array;
  source: Uint8Array;
  crop: IconCrop;
}

export type ProjectIconStore = ReturnType<typeof createProjectIconStore>;

/**
 * プロジェクトのアイコンの画像（project_icons の表）。projects の icon_image_at と一緒に変えるのは service（同じトランザクション）。
 * プロジェクトを本当に消せば FK で一緒に消える（ゴミ箱に入れている間は残す）
 */
export function createProjectIconStore(db: DatabaseSync) {
  return {
    get(projectId: number): StoredProjectIcon | undefined {
      const row = db.prepare("SELECT image, source, crop FROM project_icons WHERE project_id = ?").get(projectId) as { image: Uint8Array; source: Uint8Array; crop: string } | undefined;
      return row && { image: row.image, source: row.source, crop: JSON.parse(row.crop) as IconCrop };
    },
    put(projectId: number, icon: StoredProjectIcon): void {
      db.prepare(
        "INSERT INTO project_icons (project_id, image, source, crop) VALUES (?, ?, ?, ?) ON CONFLICT (project_id) DO UPDATE SET image = excluded.image, source = excluded.source, crop = excluded.crop",
      ).run(projectId, icon.image, icon.source, JSON.stringify(icon.crop));
    },
    remove(projectId: number): void {
      db.prepare("DELETE FROM project_icons WHERE project_id = ?").run(projectId);
    },
  };
}
