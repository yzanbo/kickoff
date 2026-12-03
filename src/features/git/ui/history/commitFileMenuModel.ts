// 履歴のコミットのファイルの右クリックのメニュー（CommitFileMenu）の計算: ファイルを戻すときに送るもの・確かめの文
import type { GitCommit, GitFileChange } from "@shared/git/types";
import { baseName } from "@/foundation/ui/lib/format";
import { shortHash } from "./commitMenuModel";

/** どの版に戻すか（commit: このコミットの版 / parent: 1 つ前の版 = この変更を取り消す） */
export type RestoreTarget = "commit" | "parent";

/** 名前を変えたファイルなら、元の名前も一緒に戻す（新しい名前と元の名前の片方は、戻す版に無いので消える） */
const pathsOf = (file: GitFileChange) => (file.kind === "R" && file.old_path ? [file.path, file.old_path] : [file.path]);

/** ファイルを戻すときに送るもの（restore_files。最初のコミットの 1 つ前は無いので ref は null = 消す） */
export function restoreRequest(commit: Pick<GitCommit, "hash" | "parents">, file: GitFileChange, target: RestoreTarget): { ref: string | null; paths: string[] } {
  return { ref: target === "commit" ? commit.hash : (commit.parents[0] ?? null), paths: pathsOf(file) };
}

/** ファイルを戻す前の確かめの見出しと本文（何が起きるかを、変更の種類ごとに） */
export function restoreConfirm(commit: Pick<GitCommit, "hash">, file: GitFileChange, target: RestoreTarget): { title: string; message: string; confirmLabel: string } {
  const short = shortHash(commit.hash);
  const name = `「${file.path}」`;
  const old = file.old_path ? `「${file.old_path}」` : "";
  let what: string;
  if (target === "commit") {
    what =
      file.kind === "D"
        ? `${short} で消したファイルなので、作業場所の${name}を消します。`
        : file.kind === "R"
          ? `${name}を ${short} のときの中身にします（名前を変える前の${old}は消します）。`
          : `作業場所の${name}を、${short} のときの中身にします。`;
  } else {
    what =
      file.kind === "A"
        ? `${short} で足したファイルなので、作業場所の${name}を消します。`
        : file.kind === "R"
          ? `名前の変更を取り消し、${old}を ${short} の前の中身で戻します（${name}は消します）。`
          : file.kind === "D"
            ? `${short} で消した${name}を、消す前の中身で戻します。`
            : `作業場所の${name}を ${short} の前の中身にして、このコミットでの変更を取り消します。`;
  }
  return {
    title: target === "commit" ? `「${baseName(file.path)}」をこのコミットの版に戻す` : `「${baseName(file.path)}」のこの変更を取り消す`,
    message: `${what}\n\n戻した中身はステージに入ります。いまの中身のコミットしていない変更は失われます。`,
    confirmLabel: target === "commit" ? "戻す" : "取り消す",
  };
}
