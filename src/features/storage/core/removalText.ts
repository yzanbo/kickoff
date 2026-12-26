// まとめて消した結果と、途中で終わったあとの知らせの文（純粋）
import type { StorageNotice, StorageRemoveHow } from "@shared/storage/types";
import type { PartlyRemoved, StorageRemoveOutcome } from "./sources";
import type { JobTarget, StorageJob } from "./store";

export interface Finished {
  label: string;
  outcome: StorageRemoveOutcome;
}

/** 済んだものの結果。failure（途中で止まったわけ）があれば、済まなかったものはその理由で残ったとする */
export const finishedOf = ({ targets }: Pick<StorageJob, "targets">, failure: string | null = null): Finished[] =>
  targets.flatMap((target) => {
    const { label, outcome } = target;
    if (outcome) return [{ label, outcome }];
    return failure === null ? [] : [{ label, outcome: failedOutcome(target, failure) }];
  });

/** 途中で失敗したものの結果。ゴミ箱に入れたあと・完全に消し始めたあとなら、「そのまま残った」とは言わない */
export function failedOutcome({ state, trash_id }: Pick<JobTarget, "state" | "trash_id">, reason: string): StorageRemoveOutcome {
  if (trash_id !== null) return { kind: "trashed", note: `ゴミ箱に入れましたが、そのあとで失敗しました（${reason}）` };
  return state === "purging" ? { kind: "kept", reason: `途中まで消えていることがあります（${reason}）`, partly: "stopped" } : { kind: "kept", reason };
}

/** 消し終えた結果（gone = もうなかったものは数えない） */
export function finishedNotice(how: StorageRemoveHow, finished: readonly Finished[]): StorageNotice {
  const found = finished.filter((f) => f.outcome.kind !== "gone");
  const count = (kind: StorageRemoveOutcome["kind"]) => found.filter((f) => f.outcome.kind === kind).length;
  const details = found.flatMap(({ label, outcome }) => {
    if (outcome.kind === "kept") return [{ label, reason: outcome.reason }];
    return outcome.kind !== "gone" && outcome.note ? [{ label, reason: outcome.note }] : [];
  });
  const partly = found.filter((f) => f.outcome.kind === "kept" && f.outcome.partly).length;
  return { text: textOf(how, found.length, count("purged"), count("trashed"), partly), details };
}

function textOf(how: StorageRemoveHow, total: number, purged: number, trashed: number, partly: number): string {
  if (total === 0) return "選んだものは、もうありませんでした";
  const of = total === 1 ? "" : `${total} 件中 `;
  const n = (count: number) => (total === 1 ? "" : `${count} 件を`);
  if (partly === total) return total === 1 ? "途中まで消しました" : `${total} 件とも、途中まで消しました`;
  if (purged + trashed === 0) return total === 1 ? "消せませんでした" : `${total} 件とも消せませんでした`;
  if (trashed === 0) return `${of}${n(purged)}消しました`;
  if (purged === 0) return `${of}${n(trashed)}ゴミ箱に入れました${how === "purge" ? "（完全には消していません）" : ""}`;
  return `${of}${n(purged)}消し、${n(trashed)}ゴミ箱に入れました`;
}

/** 途中で終わったあとの、済んでいなかったものの数。resuming = ゴミ箱の片付けが続きを消す / partial = 消えかけで止まった */
export type LeftCounts = Record<"trashed" | "whole" | "resuming" | "partial", number>;

/** 消している途中で Kickoff が終わったあとの知らせ（残ったものも、残した理由もなければ null） */
export function interruptedNotice(job: Pick<StorageJob, "how" | "targets">, { trashed, whole, resuming, partial }: LeftCounts): StorageNotice | null {
  const finished = finishedOf(job);
  const { details } = finishedNotice(job.how, finished);
  const keptAs = (partly: PartlyRemoved | undefined) => finished.filter((f) => f.outcome.kind === "kept" && f.outcome.partly === partly).length;
  const [kept, resumed, broken] = [whole + keptAs(undefined), resuming + keptAs("resuming"), partial + keptAs("stopped")];
  const stopped = trashed + (job.how === "purge" ? finished.filter((f) => f.outcome.kind === "trashed").length : 0);
  const left = [stopped > 0 ? `${stopped} 件がゴミ箱に` : "", kept > 0 ? `${kept} 件がそのまま` : ""].filter(Boolean);
  const texts = [
    left.length > 0 ? `${left.join("、")}残っています` : "",
    resumed > 0 ? `${resumed} 件は途中まで消えていて、元に戻せません（残りは自動で消します）` : "",
    broken > 0 ? `${broken} 件は途中まで消えていることがあります（残りは、もう一度選ぶと消せます）` : "",
  ].filter(Boolean);
  if (texts.length > 0) return { text: `前に選んだ ${job.targets.length} 件のうち、${texts.join("。")}`, details };
  return details.length > 0 ? { text: "前に選んだものを消しました。済まなかったことがあります", details } : null;
}
