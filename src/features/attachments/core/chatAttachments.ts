// チャットの添付の API（chat の ChatAttachments）: 添付の保存先と、送る文に添付のパスを書き添える見出し
import fs from "node:fs/promises";
import path from "node:path";
import type { ChatAttachments, TranscriptFiles } from "@/features/chat/core/index";
import type { Project } from "@shared/projects/types";
import { isInside } from "@/foundation/core/system/paths";
import { appendNote, CAPTURE_HEADING, captureLine, NOTE_SNAPSHOT_HEADING, noteSnapshotLine } from "./attachmentNotes";
import { answersWithAttachments, withAttachmentNote, type UploadStore } from "./uploads";

/** 添付の置き場から、チャットの添付の APIを作る（noteDirOf = プロジェクトのノートのフォルダ。ノートの写しの元のノートを引く。なければ元のノートは書かない） */
export function chatAttachmentsOf(uploads: UploadStore, noteDirOf: (project: Project) => string | null = () => null): ChatAttachments {
  return {
    dir: uploads.dir,
    ...transcriptFilesOf(uploads),
    answers: (answers, attachments) => answersWithAttachments(uploads, answers, attachments),
    async discard(ids) {
      for (const id of ids) if (await uploads.resolve(id)) await uploads.remove(id).catch(() => {});
    },
    // ノートの写しと取ったものの見出しは、保存したときの記録（uploads.meta）から書く。見つからない添付・ノートは書かない
    async promptNote(text, attachments, project) {
      const noteDir = project ? noteDirOf(project) : null;
      const files = [];
      const snapshots: string[] = [];
      const captures: string[] = [];
      for (const attachment of attachments) {
        const resolved = await uploads.resolve(attachment.id);
        if (!resolved) continue;
        const saved = await uploads.meta(attachment.id);
        if (saved?.kind === "capture") captures.push(captureLine(resolved.path, saved));
        else if (saved?.kind === "note") snapshots.push(noteSnapshotLine(resolved.path, saved, noteDir ? await noteFile(noteDir, saved.note) : null));
        else files.push({ path: resolved.path, attachment });
      }
      return appendNote(appendNote(withAttachmentNote(text, files), NOTE_SNAPSHOT_HEADING, snapshots), CAPTURE_HEADING, captures);
    },
  };
}

/** 記録で引き継ぐ文の API（添付の場所・会話の全文をファイルにして置く）。チャットの添付の API の一部で、AI を替える・作業場所を移す・子チャットも使う */
export function transcriptFilesOf(uploads: Pick<UploadStore, "save" | "resolve">): TranscriptFiles {
  return {
    locate: async (attachment) => (await uploads.resolve(attachment.id))?.path ?? null,
    async saveText(name, text) {
      const attachment = await uploads.save({ name, type: "text/plain", bytes: new TextEncoder().encode(text) });
      const saved = await uploads.resolve(attachment.id);
      if (!saved) throw new Error(`置いたファイルを読めません（${name}）`);
      return { attachment, path: saved.path };
    },
  };
}

/** ノートのフォルダの中のファイルの絶対パス（外を指す・ないなら null） */
async function noteFile(dir: string, note: string): Promise<string | null> {
  const file = path.join(dir, note);
  if (!isInside(dir, file) || file === dir) return null;
  return (await fs.stat(file).then((s) => s.isFile(), () => false)) ? file : null;
}
