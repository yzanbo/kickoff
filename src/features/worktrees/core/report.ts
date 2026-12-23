// ワークツリーの後始末の結果の文（純粋な関数。AI に返す文とチャットのお知らせで同じものを使う）
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { verdictNotes, type RemoteVerdict } from "@shared/worktrees/remoteBranch";

/** 取り込み済みか（ローカルで本体のブランチに入っている / GitHub で PR がマージ済み / どちらでもない = null） */
type MergeState = { via: "local"; into: string } | { via: "github"; pr: number } | null;

/** 消す前に確かめたこと */
export interface FinishFacts {
  branch: string | null;
  /** コミットしていない変更のファイルの数（数えられなければ null） */
  changes: number | null;
  merged: MergeState;
  /** 本体のブランチに入っていないコミットの数（ブランチから外れていれば、消すとどこからもたどれなくなる数。GitHub でマージ済みなら数えない。数えられなければ null） */
  unmerged: number | null;
}

/** 後始末でしたこと */
export interface FinishOutcome extends FinishFacts {
  /** ワークツリーは片付いたが、手元のブランチを消せずに残った（理由は warning） */
  branchKept: boolean;
  /** ゴミ箱の件の ID（フォルダごと入れた件。フォルダがすでになく、控えに入れるものもなければ null） */
  trashId: string | null;
  /** フォルダごとゴミ箱に入れたか（フォルダがすでになかったら false = 入れたのは、ブランチ（外れていたら失うコミット）の控えだけ） */
  folderInTrash: boolean;
  /** Docker のデータ: 後片付けで消す / 組の名前を共有しているので残す / なし */
  docker: "removed" | "kept_shared" | "none";
  /** 後片付けで消す GitHub 側のブランチ（「origin/feat-x」。消さなければ null。消せたかは後片付けの知らせとチャットのお知らせ） */
  remote: string | null;
  /** 本体に戻したチャットの数 */
  chats: number;
  /** そのうち、会話を引き継げなかった数 */
  handover_failed: number;
}

/** 取り込み済みの書き方（「ローカル」「GitHub の PR #12」） */
const mergedText = (merged: Exclude<MergeState, null>) => (merged.via === "local" ? `ローカル（${merged.into}）` : `GitHub の PR #${merged.pr}`);

/** 消すと失うもの（取り込んでいないコミット・コミットしていない変更）の文。なければ null */
export function lossText(facts: FinishFacts): string | null {
  const commits = facts.merged !== null || facts.unmerged === 0 ? [] : [facts.unmerged === null ? "取り込んでいないコミット（数は分かりません）" : `取り込んでいないコミット ${facts.unmerged} 個`];
  const changes = facts.changes === 0 ? [] : [facts.changes === null ? "変更（数は分かりません）" : `変更 ${facts.changes} ファイル`];
  const parts = [...commits, ...changes];
  return parts.length > 0 ? parts.join("・") : null;
}

/** 消す前に確かめた結果の文（予約したときに AI に返す） */
export function plannedText(facts: FinishFacts): string {
  const name = facts.branch ? `ブランチ ${facts.branch}` : "ブランチなし";
  const loss = lossText(facts);
  const merged = facts.merged ? `取り込み済み（${mergedText(facts.merged)}）です。` : "まだ本体に取り込まれていません。";
  return `${name} は${merged}${loss ? `${loss}はゴミ箱に入れてから消し、${TRASH_KEEP_DAYS} 日間は Kickoff のゴミ箱から戻せます。` : "失うものはありません。"}`;
}

/**
 * 後始末の結果の文（AI に返す文とチャットのお知らせ。すぐ済ませる手順の結果で、裏で続ける後片付けは「裏で…します」と書き、できたかは入れない）。
 * フォルダはコミットしていない変更・無視しているファイルごとゴミ箱に入るので、失うものがなくても戻せることを書く
 */
export function finishedText(o: FinishOutcome): string {
  const name = o.branch ? `ワークツリー（ブランチ ${o.branch}）` : "ワークツリー";
  const loss = lossText(o);
  const lines: string[] = [];
  if (o.merged && !loss) lines.push(`取り込み済み（${mergedText(o.merged)}）の${name}を片付けました。`);
  else if (o.merged) lines.push(`取り込み済み（${mergedText(o.merged)}）の${name}を片付けました。${loss}をゴミ箱に入れて消しました。`);
  else if (loss) lines.push(`${name}を片付けました。${loss}をゴミ箱に入れて消しました。`);
  else lines.push(`${name}を片付けました（失うものはありませんでした）。`);
  if (o.folderInTrash) lines.push(`フォルダは、コミットしていない変更・無視しているファイル（.env など）ごと、${TRASH_KEEP_DAYS} 日間は Kickoff のゴミ箱から戻せます。`);
  else if (o.trashId) lines.push(`${o.branch ? "ブランチ" : "コミット"}は、${TRASH_KEEP_DAYS} 日間は Kickoff のゴミ箱から${o.branch ? "" : "新しいブランチとして"}戻せます（フォルダは戻りません）。`);
  if (o.docker === "removed") lines.push("Docker のコンテナとデータ（ボリューム）も裏で消します（戻せません）。");
  if (o.docker === "kept_shared") lines.push("Docker の組の名前を本体などと共有しているので、Docker のデータは消さずに残しました。");
  if (o.remote) lines.push(`GitHub 側のブランチ（${o.remote}）も裏で消します。`);
  if (o.chats > 0) lines.push(`このワークツリーで作業していたチャット ${o.chats} 件は、次から本体で動きます。${o.handover_failed > 0 ? `うち ${o.handover_failed} 件は、会話を引き継げませんでした。` : ""}`);
  return lines.join("\n");
}

/** AI の後始末で、GitHub 側のブランチをどうしたか（later = 予約なので、片付けるときに確かめる・no_target = 相手がない・branch_changed = 確かめている間にブランチが替わった・branch_kept = 手元のブランチを消せなかった） */
export type RemoteAnswer = { kind: "not_asked" } | { kind: "later" } | { kind: "no_target" } | { kind: "branch_changed" } | { kind: "branch_kept" } | { kind: "checked"; verdict: RemoteVerdict; crossed: string | null };

/** GitHub 側のブランチをどうしたかの文（AI の答えとお知らせ。消すことは finishedText に書くので、ここでは消さない追いかけ先だけを添える。添えるものがなければ null） */
export function remoteAnswerText(answer: RemoteAnswer): string | null {
  const kept = "GitHub 側のブランチには触っていません";
  switch (answer.kind) {
    case "not_asked":
      return `${kept}。`;
    case "later":
      return "GitHub 側のブランチは、片付けるときに確かめ、PR がマージ済みで消してよいときだけ消します。";
    case "no_target":
      return `${kept}（当たるブランチがありません）。`;
    case "branch_changed":
      return `${kept}（確かめている間に、ワークツリーのブランチが替わりました）。`;
    case "branch_kept":
      return `${kept}（手元のブランチを消せなかったため）。`;
    case "checked": {
      // 画面は GitHub を使っていなければ行ごと出さないが、AI には頼まれたことをしなかった理由を返す
      const notes = answer.verdict.kind === "none" ? ["リモートが GitHub のものと分からないので、確かめられませんでした"] : verdictNotes(answer.verdict, answer.crossed);
      if (answer.verdict.kind === "deletable") return notes.length > 1 ? `${notes[1]}。` : null;
      return `${kept}${notes.length > 0 ? `（${notes.join("。")}）` : ""}。`;
    }
  }
}
