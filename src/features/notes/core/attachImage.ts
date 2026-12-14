import fs from "node:fs/promises";
import path from "node:path";
import { extensionOf, joinPath, numberedName, parentPath } from "@shared/foundation/path";
import { isHiddenNotePath, MAX_NOTE_ASSET_BYTES } from "@shared/notes/fileKinds";
import { noteExtensionOf } from "@shared/notes/kinds";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { FolderFiles } from "@/foundation/core/files/folderFiles";
import { contentTypeOf } from "@/foundation/core/http/assets";

/** JPEG の画像サイズを持つフレームが、画素のスキャンより先にあることを確かめる。 */
function hasJpegFrame(data: Buffer): boolean {
  let offset = 2;
  let frame = false;
  while (data[offset] === 0xff) {
    while (data[offset] === 0xff) offset++;
    const marker = data[offset++];
    if (marker === undefined || marker === 0xd9 || offset + 2 > data.length) return false;
    if (marker === 0x01) continue;
    const length = data.readUInt16BE(offset);
    const end = offset + length;
    if (length < 2 || end > data.length) return false;
    if (marker === 0xda) return frame && length >= 6 && end < data.length;
    // C4 はハフマン表、C8 は拡張用、CC は算術符号化の表。画像サイズは入っていない。
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (length < 8 || data.readUInt16BE(offset + 5) === 0) return false;
      frame = true;
    }
    offset = end;
  }
  return false;
}

// 名前・申告された MIME だけでは決めない。SVG などの文書は新規添付しない。
function imageExtension(data: Buffer): string {
  const head = data.subarray(0, 12).toString("hex");
  if (head.startsWith("89504e470d0a1a0a") && data.toString("latin1", 12, 16) === "IHDR" && data.length >= 33) return "png";
  if (head.startsWith("ffd8ff")) {
    if (!hasJpegFrame(data)) throw new Invalid("JPEG の画像データを読み込めません");
    return "jpg";
  }
  if (/^47494638(37|39)61/.test(head) && data.length >= 13) return "gif";
  if (head.startsWith("52494646") && head.endsWith("57454250") && data.length >= 20) return "webp";
  if (head.startsWith("424d") && data.length >= 26) return "bmp";
  if (head.startsWith("00000100") && data.length >= 22 && data.readUInt16LE(4) > 0) return "ico";
  if (data.toString("latin1", 4, 8) === "ftyp" && data.length >= 16) {
    const end = Math.min(data.readUInt32BE(0), data.length);
    for (let i = 8; i + 4 <= end; i += 4) {
      if (i !== 12 && ["avif", "avis"].includes(data.toString("latin1", i, i + 4))) return "avif";
    }
  }
  throw new Invalid("添付できる画像は PNG・JPEG・GIF・WebP・AVIF・BMP・ICO です");
}

function imageName(file: File, ext: string): string {
  const name = file.name;
  if (!name || name === "blob") return `画像 ${new Date().toISOString().replace(/[:.]/g, "-")}.${ext}`;
  if (name.startsWith(".") || /[\\/\x00-\x1f]/.test(name)) throw new Invalid("この画像の名前は使えません");
  if (!extensionOf(name)) return `${name}.${ext}`;
  if (contentTypeOf(name) !== contentTypeOf(`image.${ext}`)) throw new Invalid("画像の拡張子と中身が一致しません");
  return name;
}

/** 置き場の中に現存する書類を起点にする。送られた画像の名前でフォルダは決めない。 */
export async function attachImage(files: FolderFiles, note: string, file: unknown): Promise<string> {
  if (!noteExtensionOf(note) || isHiddenNotePath(note)) throw new Invalid("編集できるノートを指定してください");
  if (!(file instanceof File)) throw new Invalid("画像がありません");
  if (file.size > MAX_NOTE_ASSET_BYTES) throw new Invalid("添付できる画像は 1 枚 50 MiB までです");
  const data = Buffer.from(await file.arrayBuffer());
  const original = imageName(file, imageExtension(data));
  const identity = async () => {
    const { path: real } = await files.rawFile(note);
    const { dev, ino } = await fs.stat(real);
    await fs.access(real, fs.constants.W_OK);
    return { real, dev, ino };
  };
  const originalNote = await identity();
  const checkNote = async () => {
    const current = await identity();
    if (current.real !== originalNote.real || current.dev !== originalNote.dev || current.ino !== originalNote.ino) {
      throw new NotFound("添付先のノートが移動したか、置き換わりました");
    }
  };
  const folder = parentPath(note);
  const key = (name: string) => name.normalize("NFC").toLowerCase();
  const taken = new Set((await fs.readdir(path.dirname(await files.inside(note)))).map(key));
  const exists = (name: string) => taken.has(key(name));
  for (;;) {
    const name = exists(original) ? numberedName(original, exists) : original;
    const rel = joinPath(folder, name);
    try {
      await files.create(rel, { dir: false, content: data }, checkNote);
      return rel;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new NotFound("添付先のフォルダまたはノートがなくなりました");
      // 一覧を読んだあとに同名が増えた場合も、排他的な新規作成で競合したものだけを採番し直す。
      if (!(error instanceof Conflict) && (error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      taken.add(key(name));
    }
  }
}
