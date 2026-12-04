// 履歴のコミットのファイルの右クリックのメニュー（CommitFileMenu）の計算: ファイルを戻すときに送るもの・確かめの文
import type { GitCommit, GitFileChange } from "@shared/git/types";
import { baseName } from "@/foundation/ui/lib/format";
import { shortHash } from "./commitMenuModel";

/** どのときの中身に戻すか（commit: このコミットのとき / parent: 1 つ前のコミットのとき = この変更を取り消す） */
export type RestoreTarget = "commit" | "parent";

/** 名前を変えたファイルなら、元の名前も一緒に戻す（新しい名前と元の名前の片方は、戻す先のコミットに無いので消える） */
const pathsOf = (file: GitFileChange) => (file.kind === "R" && file.old_path ? [file.path, file.old_path] : [file.path]);

/** ファイルを戻すときに送るもの（restore_files。最初のコミットの 1 つ前は無いので ref は null = 消す） */
export function restoreRequest(commit: Pick<GitCommit, "hash" | "parents">, file: GitFileChange, target: RestoreTarget): { ref: string | null; paths: string[] } {
  return { ref: target === "commit" ? commit.hash : (commit.parents[0] ?? null), paths: pathsOf(file) };
}

/** 戻すと作業場所で何が起きるか（変更の種類ごと。消える・戻るファイルを名前で書く） */
function restoreEffect(short: string, file: GitFileChange, target: RestoreTarget): string {
  const name = `「${file.path}」`;
  const old = `「${file.old_path ?? ""}」`;
  if (target === "commit") {
    if (file.kind === "D") return `${short} で消したファイルなので、作業場所の${name}を消します。`;
    if (file.kind === "R") return `${name}を ${short} のときの中身にします（名前を変える前の${old}は消します）。`;
    return `作業場所の${name}を、${short} のときの中身にします。`;
  }
  if (file.kind === "A") return `${short} で足したファイルなので、作業場所の${name}を消します。`;
  if (file.kind === "R") return `名前の変更を取り消し、${old}を ${short} の前の中身で戻します（${name}は消します）。`;
  if (file.kind === "D") return `${short} で消した${name}を、消す前の中身で戻します。`;
  return `作業場所の${name}を ${short} の前の中身にして、このコミットでの変更を取り消します。`;
}

/** ファイルを戻す前の確かめの見出しと本文 */
export function restoreConfirm(commit: Pick<GitCommit, "hash">, file: GitFileChange, target: RestoreTarget): { title: string; message: string; confirmLabel: string } {
  const what = restoreEffect(shortHash(commit.hash), file, target);
  return {
    title: target === "commit" ? `「${baseName(file.path)}」をこのコミットのときの中身に戻す` : `「${baseName(file.path)}」のこの変更を取り消す`,
    message: `${what}\n\n戻した中身はステージに入ります。いまの中身のコミットしていない変更は失われます。`,
    confirmLabel: target === "commit" ? "戻す" : "取り消す",
  };
}
