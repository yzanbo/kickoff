// Excel のブックを読む・書く口。exceljs と jszip は Excel を開いたときに初めて読む（どちらも大きいので、起動の束・ノートの束に入れない）
import type { Workbook } from "exceljs";
import { areaField, type NoteArea } from "@shared/notes/areas";
import { notesApi } from "@/features/notes/ui/api";
import { officeTooLarge } from "./noteOfficeModel";
import { EMPTY_XLSX_DRAWING, xlsxDrawingParts, xlsxLossyParts } from "./xlsxSheetModel";

type ExcelModule = typeof import("exceljs");

/** exceljs（画面の束では CommonJS の中身が default に入る） */
async function loadExcel(): Promise<ExcelModule> {
  const mod = await import("exceljs");
  return (mod as unknown as { default?: ExcelModule }).default ?? mod;
}

/** バイトの指紋（コアの folderFiles の hashOf と同じ SHA-1 の 16 進。保存のときに開いたときの指紋として渡し、ほかで変わっていれば 409 を受ける） */
async function sha1Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** ファイルの中身と指紋（大きすぎれば tooLarge。見出しで先に確かめ、超えたら中身を読まずに切る） */
export async function readXlsxFile(url: string): Promise<{ data: ArrayBuffer; hash: string } | "tooLarge"> {
  const controller = new AbortController();
  const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
  if (!res.ok) throw new Error(`ファイルを読めませんでした（${res.status}）`);
  if (officeTooLarge(res.headers.get("content-length"))) {
    controller.abort();
    return "tooLarge";
  }
  const data = await res.arrayBuffer();
  if (officeTooLarge(null, data.byteLength)) return "tooLarge";
  return { data, hash: await sha1Hex(data) };
}

/**
 * ブックを開く。lossy は保存すると消える部品の呼び名（zip の中の名前で見る。1 つでもあれば中で直させない）。
 * 見るだけのブックが読めなければ、図形を空にして読み直す（exceljs が読めない書き方の図形で、表まで見られなくしない）
 */
export async function openXlsx(data: ArrayBuffer): Promise<{ workbook: Workbook; lossy: string[] }> {
  const [ExcelJS, JSZip] = await Promise.all([loadExcel(), import("jszip").then((m) => m.default)]);
  const zip = await JSZip.loadAsync(data);
  const names = Object.keys(zip.files);
  const lossy = xlsxLossyParts(names);
  const load = async (bytes: ArrayBuffer) => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes);
    return workbook;
  };
  const first = await load(data).then((workbook) => ({ workbook }), (error: unknown) => ({ error }));
  if ("workbook" in first) return { workbook: first.workbook, lossy };
  const drawings = xlsxDrawingParts(names);
  if (lossy.length === 0 || drawings.length === 0) throw first.error;
  for (const name of drawings) zip.file(name, EMPTY_XLSX_DRAWING);
  return { workbook: await load(await zip.generateAsync({ type: "arraybuffer" })), lossy };
}

/**
 * ブックを xlsx のバイトにしてコアに保存する（コアは書く前に元の写しを Kickoff のゴミ箱に控える）。baseHash が null なら指紋なしで上書き。
 * 新しい指紋を返す。ほかで変わっていれば 409 の ApiError を投げる。
 * exceljs は式の答えを計算しないので、Excel が開いたときに計算し直すよう印を付ける（書き換えたセルを使う式の、古い答えを残さない）
 */
export async function saveXlsx(workbook: Workbook, at: { projectId: number; area: NoteArea; path: string; baseHash: string | null }): Promise<string> {
  workbook.calcProperties.fullCalcOnLoad = true;
  const bytes = await workbook.xlsx.writeBuffer();
  const saved = await notesApi("PUT /api/projects/:projectId/note/binary", {
    params: { projectId: at.projectId },
    query: { path: at.path, ...(at.baseHash === null ? {} : { base_hash: at.baseHash }), ...areaField(at.area) },
    body: { file: new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) },
  });
  return saved.hash;
}
