// 作業場所を移すときに持っていった変更（記録の workplace_moved の carry）の文。会話の 1 行・移したあとの知らせ・AI への知らせのどれも、記録から作る
import type { WorkplaceCarry } from "@shared/chat/chatEvent";
import { fileNames } from "@shared/foundation/fileNames";

/** AI に名前を並べるファイルの数（直すものを取りこぼさないよう、画面の文より多く） */
const AI_FILES_MAX = 50;

/** まだ直っていないファイル（リポジトリの一番上からのパス） */
interface OpenCarryFiles {
  unresolved: string[];
  blocked: string[];
}

/** 利用者に見せる、持っていった変更の様子（ぶつかったファイル・入らなかったファイル・ステージの状態・控え） */
export function carryLines(carry: WorkplaceCarry): string[] {
  const names = (files: WorkplaceCarry["blocked"]) => fileNames(files.map((f) => f.path));
  return [
    ...(carry.unresolved.length ? [`持っていった変更が、移した先とぶつかっています: ${names(carry.unresolved)}`] : []),
    ...(carry.blocked.length ? [`移した先に同じ名前のファイルがあり、入らなかった新しいファイル: ${names(carry.blocked)}`] : []),
    ...(carry.untaken?.length ? [`移した先のマージの決まり（.gitattributes）のために入らず、移した先の中身のままのファイル: ${fileNames(carry.untaken)}`] : []),
    ...(carry.unstaged ? ["ステージの状態は元どおりではありません"] : []),
    ...(carry.stage_only?.length ? [`ステージしたときだけの中身（作業フォルダの中身とは違うもの）が入らなかったファイル: ${fileNames(carry.stage_only)}`] : []),
    "持っていった変更の控えは、履歴の退避に残してあります",
  ];
}

/** 持っていけない、中の別のリポジトリ（サブモジュールと、git add していないもの）のこと（移す前の確かめ・承認・移したあとの知らせのどれも同じ文） */
export const submodulesNote = (submodules: readonly string[]): string => `中の別の Git リポジトリ（サブモジュールなど）の変更は持っていけないので、元の作業場所に残します: ${fileNames(submodules)}`;

/** 控えのコミットからの取り出し方（AI に伝える） */
function backupNote(sha: string, blocked: boolean): string {
  return [
    `持ってきた変更の控えはコミット ${sha} です。中身は git show ${sha}:<パス>`,
    ...(blocked ? [`、入らなかった新しいファイルは git show ${sha}^3:<パス>`] : []),
    `、ステージしたときの中身は git show ${sha}^2:<パス> で取り出せます（パスはリポジトリの一番上から）。`,
  ].join("");
}

/** マージの決まりで入らなかった変更の知らせ（AI に 1 回だけ伝える。ぶつかったのではないので、先に直すものには数えない） */
export function carryUntakenNote(untaken: readonly string[], backup: string): string {
  return `次のファイルの変更は、移した先のマージの決まり（.gitattributes の merge）のために入らず、移した先の中身のままです: ${fileNames(untaken, AI_FILES_MAX)}。頼まれた作業に要るなら、控えから取り出して合わせてください。${backupNote(backup, false)}`;
}

/** 直すものはないが、入れ直したのでステージが外れたことの知らせ（AI に 1 回だけ伝える。git add した新しいファイルは、入れ直しても Git がステージに入れる） */
export function carryUnstagedNote(carry: WorkplaceCarry): string {
  return `持ってきた変更は${carry.untaken?.length || carry.stage_only?.length ? "" : "全部"}入りましたが、もとからあるファイルのステージは外れています（git add していた新しいファイルは、ステージに入ったままです。先に直すものはありません）。${backupNote(carry.backup, false)}`;
}

/** ステージしたときだけの中身が入らなかったことの知らせ（AI に 1 回だけ伝える） */
export function carryStageOnlyNote(files: readonly string[], backup: string): string {
  return `次のファイルは、ステージしたときの中身が作業フォルダの中身と違っていて、その中身は入っていません: ${fileNames(files, AI_FILES_MAX)}。要るなら git show ${backup}^2:<パス> で取り出してください（パスはリポジトリの一番上から）。`;
}

/** 頼まれた作業より先に直すことの知らせ（直し終えるまで、AI に送るたびに添える。files = まだ直っていないファイル） */
export function carryConflictNote(carry: WorkplaceCarry, files: OpenCarryFiles): string {
  return [
    "作業場所を移すときに持ってきた、コミットしていない変更が、移した先の中身とぶつかったままです。頼まれた作業を始める前に、先に直してください。",
    ...(files.unresolved.length ? [`- ぶつかったファイル: ${fileNames(files.unresolved, AI_FILES_MAX)}（両方の中身が印つきで残っているか、片方の中身だけが残っています）`] : []),
    ...(files.blocked.length ? [`- 入らなかった新しいファイル: ${fileNames(files.blocked, AI_FILES_MAX)}（移した先に同じ名前のファイルがあり、移した先の中身のままです）`] : []),
    "- どちらを残すか迷ったら、作業を始める前に利用者に聞いてください。",
    ...(files.unresolved.length ? ["- 直したら、git add（消すなら git rm）で解決済みにしてください。"] : []),
    `- ${backupNote(carry.backup, carry.blocked.length > 0)}`,
  ].join("\n");
}
