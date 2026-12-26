// 添付の機能のコアの入口（ほかの機能はここだけを読む）
import path from "node:path";
import type { Project } from "@shared/projects/types";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { StorageApi } from "@/features/storage/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { ChatStoreDeps } from "@/features/chat/core/index";
import { sweepUnusedUploads } from "./attachmentsCleanup";
import { uploadStorageSource } from "./storageSource";
import { UploadStore } from "./uploads";
import { uploadRoutes, type UploadSourceCheck } from "./routes/uploads";
import { chatAttachmentsOf } from "./chatAttachments";
import type { ChatAttachments } from "@/features/chat/core/index";

export { UploadStore } from "./uploads";
export { chatAttachmentsOf, transcriptFilesOf } from "./chatAttachments";

export interface AttachmentsEnv {
  /** 添付の置き場所（省けば保存先の uploads/） */
  dir?: string;
}

export interface AttachmentsApi {
  uploads: UploadStore;
  /** チャットの添付の API（保存先・送る文に添付のパスを書き添える） */
  forChat: ChatAttachments;
  /** ツールの結果の画像を読んでよいフォルダを足す（上の機能が登録する。notes がノートのフォルダを足す） */
  addImageDir(dirOf: (project: Project) => string): void;
  /** プロジェクトのノートのフォルダを引く関数を渡す（notes が登録する。送る文にノートの写しの元のノートのパスを書き添える） */
  useNoteDir(dirOf: (project: Project) => string): void;
  /** 添付にしてはいけない場所かを聞く関数を足す（notes が AI に見せないノートの場所を登録する） */
  denyUploadFrom(check: UploadSourceCheck): void;
}

/** 添付の置き場（保存先からの相対） */
export const UPLOADS_FOLDER = "uploads";

/** 添付の置き場と、添付・ツールの結果の画像の表示 */
export function createAttachments(k: Kernel, deps: { storage: StorageApi; trash: TrashApi; chatStore: () => Pick<ChatStoreDeps, "chats" | "events" | "projects" | "groups"> }, env: AttachmentsEnv): CoreFeature<AttachmentsApi> {
  const dir = env.dir ?? path.join(k.paths.dataDir, UPLOADS_FOLDER);
  deps.storage.register(uploadStorageSource(dir));
  const uploads = new UploadStore(dir);
  // 入力欄に付けたまま送らなかった添付は、どこからも使われないまま 30 日たったら消す（ゴミ箱には入れない）
  deps.trash.addSweepStep(() => sweepUnusedUploads({ store: deps.chatStore(), uploads }));
  const imageDirs: ((project: Project) => string)[] = [];
  let noteDirOf: ((project: Project) => string) | null = null;
  const sourceChecks: UploadSourceCheck[] = [];
  return {
    name: "attachments",
    api: { uploads, forChat: chatAttachmentsOf(uploads, (p) => noteDirOf?.(p) ?? null), addImageDir: (dirOf) => void imageDirs.push(dirOf), useNoteDir: (dirOf) => void (noteDirOf = dirOf), denyUploadFrom: (check) => void sourceChecks.push(check) },
    routes: [{ legacy: (app) => uploadRoutes(app, { uploads, store: deps.chatStore(), imageDirs, sourceChecks }) }],
  };
}
