// 元のブランチの様子を、調べた事実から決める（Git は読まない）
import type { MergedIntoState, WorktreeBaseStatus } from "@shared/worktrees/baseStatus";

/** 元のブランチについて調べたこと */
export interface BaseFacts {
  /** 元が既定のブランチか（マージされる側なので、マージ済みかは見ない） */
  isDefault: boolean;
  /** 元のブランチが、手元かリモートに残っているか */
  exists: boolean;
  /** 既定のブランチの名前（なければ null） */
  defaultName: string | null;
  /** 元のブランチのいまの先が、全部、既定のブランチに含まれているか（調べられなければ null） */
  inDefault: boolean | null;
  /** 作ったときに、もう既定のブランチに含まれていたか（自分のコミットがまだないブランチも含まれて見えるので、これだけでは「マージ済み」と言えない） */
  startedInDefault: boolean;
  /** 元のブランチのいまの先まで入っている、マージ済みの PR の行き先（PR がない・マージのあとに元が進んでいれば null） */
  pull: { into: string; into_state: MergedIntoState } | null;
}

/** 決めた様子（数は、このあとで比べる相手が決まってから数える） */
export type BaseVerdict = Pick<WorktreeBaseStatus, "state" | "into" | "into_state">;

const verdict = (state: "open" | "gone"): BaseVerdict => ({ state, into: null, into_state: null });

/** 上から見て、最初に当てはまったものにする。調べられないものは「マージ済み」にしない（誤って出すより、数を出すほうが害が小さい） */
export function baseVerdictOf({ isDefault, exists, defaultName, inDefault, startedInDefault, pull }: BaseFacts): BaseVerdict {
  if (isDefault) return verdict(exists ? "open" : "gone");
  if (exists && defaultName !== null && inDefault === true && !startedInDefault) return { state: "merged", into: defaultName, into_state: "ready" };
  if (pull !== null) return { state: "merged", ...pull };
  return verdict(exists ? "open" : "gone");
}
