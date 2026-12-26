// 名前の決まりとは違う場所へ動かす、前からのタスクのファイル（中身を読んで決めた）
import { DESIGN_DIR, SPEC_DIR } from "@shared/tasks/names";

/** すぐ下に残す（仕様の本文が別の名前のファイルにあるタスクの「タスクの名前.md」。仕様書のフォルダに入れると、本文より先に仕様書として選ばれる） */
const STAY = "";

const SPECIAL: Record<number, Record<string, string>> = {
  1: { "仕様書.md": SPEC_DIR, "ウインドウバーのアプリの並び順を固定し、区切り線を入れる.md": STAY },
  5: { "スマホ連携 サーバー構成の比較と案（図）.html": SPEC_DIR },
  18: { "【済】リファクタ 方針.html": SPEC_DIR, "【済】リファクタ 計画書.html": DESIGN_DIR },
  22: { "テストを軽くする 方針.html": SPEC_DIR },
  119: { "仕様.md": SPEC_DIR, "GitHub 紐づけの AI 操作と状態表示.md": STAY },
  120: { "仕様.md": SPEC_DIR, "タスク開始ポップオーバーのチャットと AI の見せ方.md": STAY },
};

/** そのタスクのフォルダのすぐ下のファイルの行き先（タスクのフォルダからの相対。同じパスなら動かさない。決めたものでなければ null） */
export function specialTarget(number: number, file: string): string | null {
  const dir = SPECIAL[number]?.[file.normalize("NFC")];
  if (dir === undefined) return null;
  return dir === STAY ? file : `${dir}/${file}`;
}
