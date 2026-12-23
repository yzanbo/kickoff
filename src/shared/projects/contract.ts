// プロジェクトの取り決め（ルートは src/features/projects/core/routes.ts）。GitHub の連携の様子（GET /api/projects/:projectId/github）は github の機能のルート
import { blob, empty, form, route, type Contract } from "@shared/foundation/contract";
import type { ProjectIconInfo } from "./icon";
import type { ImportProjectBody, NewProjectBody, ProjectOrderBody, ProjectPatch, ProjectRepoPathBody } from "@shared/projects/types";
import type { FolderInspection, Project } from "./types";

export const projectContract = {
  /** すべてのプロジェクト（ゴミ箱のものは出さない） */
  "GET /api/projects": route<never, Project[]>({ access: "device" }),
  /** 新しいプロジェクト（フォルダを作る。ほかのプロジェクトのフォルダなら 409） */
  "POST /api/projects": route<NewProjectBody, Project>({ status: 201 }),
  /** 既存のフォルダの点検（取り込みのダイアログで、取り込む前に見せる。registered_project_id はそのフォルダのプロジェクト） */
  "GET /api/workspace/inspect": route<never, FolderInspection, { path: string }>(),
  /** 既存のフォルダを取り込む（ほかのプロジェクトのフォルダなら 409） */
  "POST /api/projects/import": route<ImportProjectBody, Project>({ status: 201 }),
  /** 書いた項目だけ変える（変えたあとのプロジェクト） */
  "PATCH /api/projects/:projectId": route<ProjectPatch, Project>(),
  /** 本体のフォルダを変える（ほかのプロジェクトのフォルダ・作業中のチャットがあれば 409） */
  "PUT /api/projects/:projectId/repo-path": route<ProjectRepoPathBody, Project>(),
  /**
   * アイコンの画像を保存して、アイコンを画像にする（本文は image = 128px の PNG・source = 長い辺 1024px までの WebP・crop = 範囲の JSON。
   * 画像は画面が描き直して送る。共通は 409）
   */
  "PUT /api/projects/:projectId/icon-image": form<Project>(),
  /** アイコンの画像を外す（画像のアイコンだったなら頭文字に戻す。共通は 409） */
  "DELETE /api/projects/:projectId/icon-image": route<never, Project>(),
  /** 印に出す画像（PNG。v は icon_image_at で、変わったら別の URL として読み直す） */
  "GET /api/projects/:projectId/icon-image": blob<{ v?: string }>(),
  /** 範囲を選び直すための元の画像（WebP） */
  "GET /api/projects/:projectId/icon-source": blob<{ v?: string }>(),
  /** 元の画像の上の切り抜きの範囲と、画像を保存した時刻 */
  "GET /api/projects/:projectId/icon": route<never, ProjectIconInfo>(),
  /** git の管理を始める（もう管理している・作業中のチャットがあれば 409） */
  "POST /api/projects/:projectId/git/init": empty(),
  /** ids の順に並べ直す（並べたあとの一覧）。moved を書けば、そのプロジェクトの所属も一緒に変える */
  "PUT /api/projects/order": route<ProjectOrderBody, Project[]>(),
  /**
   * Kickoff のゴミ箱へ入れる（作業中のチャットがあれば 409。入れたゴミ箱の ID）。クエリは上の機能が確かめの中で聞いた選択
   * （キーと値は聞いた機能が登録したものだけ。違えば 400。省けばその機能の初めの値）
   */
  "DELETE /api/projects/:projectId": route<never, { trash_id: string }, Record<string, string>>(),
} as const satisfies Contract;
