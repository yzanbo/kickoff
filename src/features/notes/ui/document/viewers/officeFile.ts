// Word・PowerPoint・Excel のファイルを、コアがそのまま流すルート（noteRawUrl）から読む。部品は丸ごとメモリに載せて読むので、大きさの上限（noteOfficeModel）を超えたら読まない
import { officeTooLarge } from "./noteOfficeModel";

/** ファイルの中身（大きすぎれば tooLarge。見出しで先に確かめ、超えたら中身を読まずに切る。読めなければ失敗を投げる） */
export async function fetchOfficeFile(url: string, init: Pick<RequestInit, "cache"> = {}): Promise<ArrayBuffer | "tooLarge"> {
  const controller = new AbortController();
  const res = await fetch(url, { ...init, signal: controller.signal });
  if (!res.ok) throw new Error(`ファイルを読めませんでした（${res.status}）`);
  if (officeTooLarge(res.headers.get("content-length"))) {
    controller.abort();
    return "tooLarge";
  }
  const data = await res.arrayBuffer();
  return officeTooLarge(null, data.byteLength) ? "tooLarge" : data;
}
