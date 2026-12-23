// プロジェクトのルート（取り決めは @shared/projects/contract.ts、手順は service.ts）
import { z } from "zod";
import { projectContract } from "@shared/projects/contract";
import type { Project } from "@shared/projects/types";
import { PROVIDER_IDS } from "@shared/settings/types";
import { PROJECT_HUES } from "@shared/foundation/hues";
import { MAX_TAG_LENGTH, MAX_TAGS, normalizeTags } from "@shared/projects/tags";
import { isIconText, PROJECT_ICON_KINDS } from "@shared/projects/icon";
import { Invalid } from "@/foundation/core/errors";
import { implement, type Param } from "@/foundation/core/http/implement";
import { formFields, idsBody } from "@/foundation/core/http/zodParts";
import { ABSOLUTE_FOLDER, isAbsoluteFolder } from "@/foundation/core/http/zodParts";
import { compactPrompt, projectIdea, projectName } from "./schemas";
import type { ProjectIconStore } from "./db/projectIcons";
import { checkedIcon, iconInfo, removeProjectIcon, saveProjectIcon, storedIcon } from "./icon";
import { changeProjectFolder, createProject, importProject, inspectFolder, reorderProjects, startProjectGit, trashProjectById, updateProject, type ProjectsCtx } from "./service";

// 新しいプロジェクト・取り込むプロジェクトの、入れるグループ（省けば No Project Group）とノートのフォルダ（省けば初めてノートを使ったときにプロジェクト名から決める）
const newProjectFields = {
  group_id: z.number().int().nullable().optional(),
  note_folder: z.string().trim().min(1).max(200).optional(),
  note_dir: z.string().trim().min(1).max(1000).refine(isAbsoluteFolder, ABSOLUTE_FOLDER).optional(),
};

// 新しいプロジェクト（idea は README の「アイデア」に書くだけ）
const newProjectSchema = z.object({
  ...newProjectFields,
  name: projectName,
  idea: projectIdea.default(null),
  parent_dir: z.string().trim().min(1),
  folder_name: z.string().trim().min(1).max(100),
  provider: z.enum(PROVIDER_IDS).optional(),
  init_git: z.boolean().default(true),
});

const importProjectSchema = z.object({
  ...newProjectFields,
  path: z.string().trim().min(1),
  name: projectName,
  init_git: z.boolean().default(false),
  provider: z.enum(PROVIDER_IDS).optional(),
});

const inspectQuery = z.object({ path: z.string().trim().min(1).max(1000) });

const repoPathSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  init_git: z.boolean().default(false),
});

const projectPatchSchema = z
  .object({
    name: projectName,
    provider: z.enum(PROVIDER_IDS),
    // プロジェクトの色（色の一覧から選ぶ）
    hue: z.number().int().refine((h) => (PROJECT_HUES as readonly number[]).includes(h), "色は一覧から選んでください"),
    // タグ（送った内容で置き換える。前後の空白・重複は除く）
    tags: z
      .array(z.string().trim().min(1).max(MAX_TAG_LENGTH))
      .max(MAX_TAGS * 5)
      .transform(normalizeTags)
      .refine((tags) => tags.length <= MAX_TAGS, `タグは ${MAX_TAGS} 個までです`),
    // 入れるグループ（null は No Project Group）
    group_id: z.number().int().nullable(),
    // 上に固定する・しまう（アーカイブ）
    pinned: z.boolean(),
    archived: z.boolean(),
    // 参照資料（パスだけ送ればよい。種類はサーバーで調べる）
    reference_paths: z.array(z.object({ path: z.string().trim().min(1).max(1000) })).max(50),
    // ノートのフォルダを、このプロジェクトだけ別の場所にする（null なら親フォルダの下）
    note_dir: z.string().trim().min(1).max(1000).refine(isAbsoluteFolder, ABSOLUTE_FOLDER).nullable(),
    // このプロジェクトの圧縮前指示（null ならなし）
    pre_compact_prompt: compactPrompt,
    post_compact_prompt: compactPrompt,
    // このプロジェクトの圧縮前指示・圧縮後指示を送るか（オフでも文は残す）
    pre_compact_enabled: z.boolean(),
    post_compact_enabled: z.boolean(),
    // GitHub で使うアカウント・連携先の remote（null なら gh で有効なアカウント・自動）と、ワークツリーの PR を見張るか
    github_account: z.string().trim().min(1).max(100).nullable(),
    github_remote: z.string().trim().min(1).max(255).nullable(),
    pr_watch: z.boolean(),
    ci_watch: z.boolean(),
    // アイコンの種類（null = 頭文字）と文字（全角 1 文字か半角 2 文字まで。null で消す）
    icon_kind: z.enum(PROJECT_ICON_KINDS).nullable(),
    icon_text: z.string().refine(isIconText, "アイコンの文字は、全角 1 文字か半角 2 文字までです").nullable(),
  })
  .partial();

// 並べ替え（moved はグループを移して落としたプロジェクトと、入れる先）
const orderBody = idsBody.extend({ moved: z.object({ id: z.number().int(), group_id: z.number().int().nullable() }).optional() });

/** 切り抜きの範囲（元の画像の px。multipart では JSON の文字で届く） */
const cropField = z
  .string()
  .transform((text, ctx) => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "範囲の形が違います" });
      return z.NEVER;
    }
  })
  .pipe(z.object({ x: z.number().min(0), y: z.number().min(0), size: z.number().positive() }));

/** 画像を保存する本文（multipart: image・source はファイル、crop は JSON の文字） */
async function iconForm(body: Record<string, unknown>) {
  const { image, source } = body;
  if (!(image instanceof File) || !(source instanceof File)) throw new Invalid("アイコンの画像・元の画像・範囲を送ってください");
  const crop = cropField.safeParse(body.crop);
  if (!crop.success) throw new Invalid("範囲の形が違います");
  return checkedIcon(new Uint8Array(await image.arrayBuffer()), new Uint8Array(await source.arrayBuffer()), crop.data);
}

// 画像はプロジェクトの ID と保存した時刻（v）で URL が変わるので、同じ URL は長く覚えてよい
const ICON_CACHE = "private, max-age=31536000, immutable";
const iconVersionQuery = z.object({ v: z.string().max(100).optional() });

/** ゴミ箱に入れる確かめで聞いた選択（キーと値は上の機能が登録したもの。確かめるのは trashProjectById） */
const trashChoicesQuery = z.record(z.string().max(100), z.string().max(100));

/** プロジェクトのルート（:projectId の引き当ては ProjectsApi.param） */
export function projectRoutes(ctx: ProjectsCtx, icons: ProjectIconStore, projectParam: Param<Project>) {
  return implement(projectContract, {
    context: { projectId: projectParam },
    "GET /api/projects": { run: () => ctx.projects.list() },
    "POST /api/projects": { body: newProjectSchema, run: ({ body }) => createProject(ctx, body) },
    "GET /api/workspace/inspect": { query: inspectQuery, run: ({ query }) => inspectFolder(ctx, query.path) },
    "POST /api/projects/import": { body: importProjectSchema, run: ({ body }) => importProject(ctx, body) },
    "PATCH /api/projects/:projectId": { body: projectPatchSchema, run: ({ projectId, body }) => updateProject(ctx, projectId, body) },
    "PUT /api/projects/:projectId/repo-path": { body: repoPathSchema, run: ({ projectId, body }) => changeProjectFolder(ctx, projectId, body) },
    "PUT /api/projects/:projectId/icon-image": { body: formFields, run: async ({ projectId, body }) => saveProjectIcon(ctx, icons, projectId, await iconForm(body)) },
    "DELETE /api/projects/:projectId/icon-image": { run: ({ projectId }) => removeProjectIcon(ctx, icons, projectId) },
    "GET /api/projects/:projectId/icon-image": {
      query: iconVersionQuery,
      run: ({ projectId }) => ({ bytes: new Uint8Array(storedIcon(icons, projectId).image), type: "image/png", cache: ICON_CACHE }),
    },
    "GET /api/projects/:projectId/icon-source": {
      query: iconVersionQuery,
      run: ({ projectId }) => ({ bytes: new Uint8Array(storedIcon(icons, projectId).source), type: "image/webp", cache: ICON_CACHE }),
    },
    "GET /api/projects/:projectId/icon": { run: ({ projectId }) => iconInfo(icons, projectId) },
    "POST /api/projects/:projectId/git/init": { run: ({ projectId }) => startProjectGit(ctx, projectId) },
    "PUT /api/projects/order": { body: orderBody, run: ({ body }) => reorderProjects(ctx, body) },
    "DELETE /api/projects/:projectId": { query: trashChoicesQuery, run: ({ projectId, query }) => trashProjectById(ctx, projectId, query) },
  });
}
