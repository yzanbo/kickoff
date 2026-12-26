// プロジェクトのノートのルート（取り決めは @shared/notes/contract.ts。Finder からの取り込みと画像添付のほかは端末にも開く）: 一覧・中身・保存・作成・名前の変更と移動・ゴミ箱・
// Finder から入れる・チャットの文から作る・ノートのチャットを始める・AI のフォルダの整理案（動かさない）。パスはノートのフォルダからの相対。
// 一覧・中身・保存・作成・名前の変更・ゴミ箱は置き場（area。省けば notes）を受け、移動は同じプロジェクトの置き場の間（to_area）も受ける。
// AI に見せないノートは AI と関わらない場所なので、ノートのチャットは作らせない
import path from "node:path";
import { z } from "zod";
import { notesContract } from "@shared/notes/contract";
import { NOTE_IMPORT_CONFLICTS, type NoteAiPlanBody, type NoteChatBody, type NoteCreateBody, type NoteFromChatBody, type NoteImportBody, type NoteMissingDismissBody, type NoteMoveBody, type NoteWriteBody } from "@shared/notes/api";
import { isHiddenNotePath, noteFileKindOf, textNoteMimeOf } from "@shared/notes/fileKinds";
import { areaOrNotes, HIDE_NOTE_CHATS, NOTE_AREAS, NOTE_AREA_LABELS, type NoteArea } from "@shared/notes/areas";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { AiHiddenNotesUnavailable } from "@shared/notes/types";
import type { UploadStore } from "@/features/attachments/core/index";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { implement, type Param } from "@/foundation/core/http/implement";
import { assetResponse, decodeLevels } from "@/foundation/core/http/assets";
import { streamFileResponse } from "@/foundation/core/http/fileStream";
import { CONTENT_REQUIRED, firstMessageShape, hasContent, notePathSchema, restrictionsShape } from "@/features/chat/core/index";
import { flag, folderPath, formFields, optionalId, repoPath } from "@/foundation/core/http/zodParts";
import type { CommonNotes } from "@/features/notes/core/commonNotes";
import type { MissingFolders } from "@/features/notes/core/missingFolders";
import type { NoteDirs } from "@/features/notes/core/noteDir";
import type { NoteService, NoteTrash } from "@/features/notes/core/service";
import type { NoteTransfer } from "@/features/notes/core/noteTransfer";
import type { NoteAreaMove } from "@/features/notes/core/noteAreaMove";
import type { NoteImport } from "@/features/notes/core/noteImport";
import { AI_HIDDEN_ATTACH_DENIED } from "@/features/notes/core/aiHiddenNotes";
import { MAX_NOTE_SOURCE_CHARS, type createNoteAi } from "@/features/notes/core/noteAi";
import type { createNoteChat } from "@/features/notes/core/noteChat";

/** HTML のノートのファイルを返すルートの前置き（この後ろが置き場のフォルダからの相対パス。画面の <base> と同じ） */
const ASSET_PREFIX: Record<NoteArea, RegExp> = { notes: /^\/api\/projects\/[^/]+\/note\/file\//, ai_hidden: /^\/api\/projects\/[^/]+\/note\/ai-hidden\/file\// };
/** 画面がそのまま表示するファイルを返すルートの前置き（この後ろが置き場のフォルダからの相対パス） */
const RAW_PREFIX: Record<NoteArea, RegExp> = { notes: /^\/api\/projects\/[^/]+\/note\/raw\//, ai_hidden: /^\/api\/projects\/[^/]+\/note\/ai-hidden\/raw\// };

/** ノートの中身の上限（文字） */
const MAX_NOTE_CHARS = 5_000_000;

/** 置き場（省けば notes） */
const area = z.enum(NOTE_AREAS).optional();
const pathQuery = z.object({ path: repoPath });
const writeSchema = z.object({ path: repoPath, content: z.string().max(MAX_NOTE_CHARS), base_hash: z.string().max(100).nullable(), area }) satisfies z.ZodType<NoteWriteBody>;
const createSchema = z.object({ path: repoPath, dir: z.boolean().optional(), content: z.string().max(MAX_NOTE_CHARS).optional(), area }) satisfies z.ZodType<NoteCreateBody>;
const missingDismissSchema = z.object({ path: repoPath, area }) satisfies z.ZodType<NoteMissingDismissBody>;
const moveSchema = z.object({
  from: repoPath,
  to: repoPath,
  to_project_id: z.number().int().positive().optional(),
  area,
  to_area: area,
  note_chats: z.enum(HIDE_NOTE_CHATS).optional(),
}) satisfies z.ZodType<NoteMoveBody>;
const fromChatSchema = z.object({
  chat_id: z.number().int().positive(),
  text: z.string().trim().min(1).max(MAX_NOTE_SOURCE_CHARS),
  summarize: z.boolean(),
  merge: z.boolean().optional(),
  append_to: repoPath.nullable(),
  folder: repoPath.nullable(),
}) satisfies z.ZodType<NoteFromChatBody>;
const aiPlanSchema = z.object({ instruction: z.string().trim().min(1).max(2000).nullable() }) satisfies z.ZodType<NoteAiPlanBody>;
/** ノートのチャットの最初の指示（どのノートについてのチャットか） */
const noteChatSchema = z.object({ ...firstMessageShape, ...restrictionsShape, path: repoPath, area }).refine(hasContent, CONTENT_REQUIRED) satisfies z.ZodType<NoteChatBody, unknown>;
/** Finder から一度に入れる数の上限 */
const MAX_IMPORT_SOURCES = 1000;
/** Finder から入れる（元はこの Mac の絶対パスだけ。あるか・どこかはコアが確かめる） */
const importSchema = z.object({
  sources: z.array(z.string().min(1).max(4000).refine((p) => path.isAbsolute(p), { message: "絶対パスではありません" })).min(1).max(MAX_IMPORT_SOURCES),
  dir: repoPath.nullable(),
  area,
  copy: z.boolean(),
  conflict: z.enum(NOTE_IMPORT_CONFLICTS).optional(),
}) satisfies z.ZodType<NoteImportBody>;
/** バイナリの保存のクエリ（base_hash は開いたときの中身の SHA-1。省けば上書き） */
const binaryQuery = z.object({ path: repoPath, base_hash: z.string().max(100).optional(), area });
/** zip の頭の 4 バイト（xlsx は zip。違う形のバイトで Excel のファイルを壊さない） */
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

/** 画面が作った Excel のファイルのバイト（multipart の file） */
async function xlsxBytesOf(path: string, file: unknown): Promise<Uint8Array> {
  if (noteFileKindOf(path) !== "xlsx") throw new Invalid("ここで保存できるのは Excel（.xlsx）のファイルだけです");
  if (!(file instanceof File)) throw new Invalid("ファイルの中身がありません");
  const data = new Uint8Array(await file.arrayBuffer());
  if (!ZIP_MAGIC.every((b, i) => data[i] === b)) throw new Invalid("Excel のファイルの形ではありません");
  return data;
}
/** * はルートが URL の生のパスから読む（Hono が解いたあとの形だと %2F・%25 を取り違える） */
const rawRest: Param<string> = { parse: (raw) => raw };
/** ファイルを返すルートが受ける Hono の Context */
type RawContext = Parameters<typeof assetResponse>[0];

export interface NoteRouteDeps {
  projectParam: Param<Project>;
  chatParam: Param<Chat>;
  dirs: NoteDirs;
  notes: NoteService;
  /** 見つからない守るフォルダの知らせ */
  missing: Pick<MissingFolders, "dismiss" | "list">;
  /** 人がゴミ箱へ入れる（ノートのチャットの、作業場所を移す予約を先に取りやめる） */
  trashByUser: NoteTrash;
  /** 動かす（行き先がほかの欄なら、ノートのチャットごと） */
  transfer: NoteTransfer;
  /** 同じプロジェクトの中で置き場をまたいで動かす */
  areaMove: NoteAreaMove;
  /** Finder から入れる */
  importNotes: NoteImport;
  common: Pick<CommonNotes, "defaultDir" | "project" | "unavailable">;
  /** AI に見せないノートを使えない理由（使えるなら null） */
  hiddenUnavailable(): AiHiddenNotesUnavailable | null;
  ai: ReturnType<typeof createNoteAi>;
  chat: ReturnType<typeof createNoteChat>;
  uploads: UploadStore;
  /** いま動かす・ゴミ箱に入れるのを断るノートかフォルダか（会議の録音中など。断るなら理由、よければ null。AI に書かせない間と同じ） */
  heldReason(project: Project, area: NoteArea, file: string): Promise<string | null>;
}

export function noteRoutes({ projectParam, chatParam, dirs, notes, missing, trashByUser, transfer, areaMove, importNotes, common, hiddenUnavailable, ai, chat, uploads, heldReason }: NoteRouteDeps) {
  /** 人が動かす・ゴミ箱に入れる前に確かめる（断るなら 409） */
  const assertMovable = async (project: Project, area: NoteArea, file: string) => {
    const reason = await heldReason(project, area, file);
    if (reason !== null) throw new Conflict(reason);
  };
  /** ルートの前置きの後ろの、置き場のフォルダからの相対パス */
  const fileOf = (c: RawContext, prefix: RegExp) => repoPath.parse(decodeLevels(new URL(c.req.url).pathname.replace(prefix, "")));
  // HTML のノートが読むファイル（中身はそのまま返し、ページとして開かれても何も動かないよう sandbox の CSP を付ける）
  const asset = (area: NoteArea) => ({
    run: async ({ projectId: project, raw: c }: { projectId: Project; raw: RawContext }) => {
      const file = fileOf(c, ASSET_PREFIX[area]);
      return assetResponse(c, file, await notes.asset(project, file, area));
    },
  });
  // 画面がそのまま表示するファイル（大きなファイルも丸ごと読まずに流す。動画・音声のシークは Range）
  const rawFile = (area: NoteArea) => ({
    run: async ({ projectId: project, raw: c }: { projectId: Project; raw: RawContext }) => {
      const file = fileOf(c, RAW_PREFIX[area]);
      return streamFileResponse(c, { name: file, path: (await notes.rawFile(project, file, area)).path });
    },
  });
  return implement(notesContract, {
    context: { projectId: projectParam, "*": rawRest },
    "GET /api/notes/defaults": {
      run: () => ({
        default_dir: dirs.defaultDir,
        common_default_dir: common.defaultDir(),
        common_project_id: common.project()?.id ?? null,
        common_unavailable: common.unavailable(),
        ai_hidden_unavailable: hiddenUnavailable(),
      }),
    },
    "GET /api/notes/users": {
      query: z.object({ path: folderPath, except: optionalId }),
      run: ({ query }) => ({ project_ids: dirs.usersOf(query.path, query.except).map((p) => p.id) }),
    },
    "GET /api/notes/search": { query: z.object({ q: z.string().max(200).default("") }), run: ({ query }) => notes.search(query.q) },
    "GET /api/projects/:projectId/notes": {
      query: z.object({ area, hidden: flag.optional() }),
      run: ({ projectId: project, query }) => notes.list(project, query.area, { hidden: query.hidden === "1" }),
    },
    "POST /api/projects/:projectId/notes/missing-folder/dismiss": {
      body: missingDismissSchema,
      run: async ({ projectId: project, body }) => {
        await missing.dismiss(project, areaOrNotes(body.area), body.path);
        return { missing: await missing.list(project, areaOrNotes(body.area)) };
      },
    },
    "GET /api/projects/:projectId/note": { query: pathQuery.extend({ area }), run: ({ projectId: project, query }) => notes.read(project, query.path, query.area) },
    "GET /api/projects/:projectId/note/file/*": asset("notes"),
    "GET /api/projects/:projectId/note/ai-hidden/file/*": asset("ai_hidden"),
    "GET /api/projects/:projectId/note/raw/*": rawFile("notes"),
    "GET /api/projects/:projectId/note/ai-hidden/raw/*": rawFile("ai_hidden"),
    "PUT /api/projects/:projectId/note": { body: writeSchema, run: ({ projectId: project, body }) => notes.write(project, body.path, body.content, body.base_hash, body.area) },
    // 大きさは /api/* の本文の上限（http/app.ts の MAX_BODY_BYTES）まで。画面が中で描く Excel は 50 MB までなので足りる
    "PUT /api/projects/:projectId/note/binary": {
      body: formFields,
      query: binaryQuery,
      run: async ({ projectId: project, body, query }) => notes.writeBinary(project, query.path, await xlsxBytesOf(query.path, body.file), query.base_hash ?? null, query.area),
    },
    "POST /api/projects/:projectId/note/image": {
      body: formFields,
      query: pathQuery.extend({ area }),
      run: ({ projectId: project, body, query }) => notes.attachImage(project, query.path, body.file, query.area),
    },
    "POST /api/projects/:projectId/notes": { body: createSchema, run: ({ projectId: project, body }) => notes.create(project, body.path, { dir: body.dir ?? false, content: body.content }, body.area, "user") },
    "POST /api/projects/:projectId/notes/move": {
      body: moveSchema,
      run: async ({ projectId: project, body }) => {
        const fromArea = areaOrNotes(body.area);
        await assertMovable(project, fromArea, body.from);
        const toArea = body.to_area ?? fromArea;
        const toProjectId = body.to_project_id ?? project.id;
        if (fromArea === "notes" && toArea === "notes") return transfer(project, body.from, toProjectId, body.to, "user");
        // AI に見せないノートは同じプロジェクトの中だけで動かす（ほかの欄へ動かすルートは、ノートのチャットを移すふつうのノートのもの）
        if (toProjectId !== project.id) throw new Invalid(`${NOTE_AREA_LABELS.ai_hidden}は、同じプロジェクトの中だけで動かせます`);
        if (fromArea === toArea) return notes.move(project, body.from, body.to, fromArea);
        return areaMove(project, { from: body.from, fromArea, to: body.to, toArea, noteChats: body.note_chats });
      },
    },
    // 端末には開かない（取り決めで device を付けない）。スマホから Mac の好きなファイルをノートのフォルダへ動かせると、note/raw/* で中身を持ち出せてしまうため
    "POST /api/projects/:projectId/notes/import": { body: importSchema, run: ({ projectId: project, body }) => importNotes(project, body, "user") },
    "DELETE /api/projects/:projectId/note": {
      query: pathQuery.extend({ area }),
      run: async ({ projectId: project, query }) => {
        await assertMovable(project, areaOrNotes(query.area), query.path);
        return { trash_id: await trashByUser(project, query.path, query.area) };
      },
    },
    // 送るときは写しと元のノートのパスを AI に伝える。写しは AI が読む置き場に入るので、ふつうのノートだけを解く（画面は AI に見せないノートでは出さない）
    "POST /api/projects/:projectId/note/snapshot": {
      body: z.object({ path: notePathSchema, area }),
      run: async ({ projectId: project, body }) => {
        if (body.area === "ai_hidden") throw new Conflict(AI_HIDDEN_ATTACH_DENIED);
        const mime = textNoteMimeOf(noteFileKindOf(body.path));
        if (mime === null) throw new Invalid("この種類のファイルは、チャットに写しを足せません（足せるのはノート・CSV・draw.io の図・文字のファイルだけです）");
        const bytes = await notes.asset(project, body.path);
        return uploads.saveNoteSnapshot({ note: body.path, mime, bytes });
      },
    },
    "POST /api/projects/:projectId/note/chat": {
      body: noteChatSchema,
      run: ({ projectId: project, body, caller }) => {
        if (body.area === "ai_hidden") throw new Conflict(`${NOTE_AREA_LABELS.ai_hidden}には、ノートのチャットを作れません（AI に中身を読ませないため）`);
        // 隠しファイルは見るだけで、名前の変更・移動・ゴミ箱もできない（チャットが付いていけない）ので作らせない
        if (isHiddenNotePath(body.path)) throw new Invalid("「.」で始まる名前（隠しファイル）には、ノートのチャットを作れません");
        return chat.startChat(project, body, caller);
      },
    },
    "POST /api/projects/:projectId/notes/ai-plan": { body: aiPlanSchema, run: ({ projectId: project, body }) => ai.aiPlan(project, body.instruction) },
    // 足したら 200（alsoStatus）、作ったら 201
    "POST /api/projects/:projectId/notes/from-chat": {
      body: fromChatSchema,
      run: async ({ projectId: project, body, useAlsoStatus }) => {
        const from = await chatParam.parse(String(body.chat_id));
        if (from.project_id !== project.id) throw new Invalid("ほかのプロジェクトのチャットです");
        const ref = await ai.fromChat(project, from, { text: body.text, summarize: body.summarize, merge: body.merge ?? false, appendTo: body.append_to, folder: body.folder }, "user");
        if (body.append_to) useAlsoStatus();
        return ref;
      },
    },
  });
}
