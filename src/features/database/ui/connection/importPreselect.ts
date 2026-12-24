// プロジェクトから取り込むダイアログ（ImportConnectionDialog）の案の並びと、初めの選び（純粋な関数）
import { sameLocalServer } from "@shared/database/endpoint";
import type { DbEnvironment, DbImportCandidate } from "@shared/database/types";

/** 案ごとの選び（取り込むか・名前・環境） */
export interface ImportChoice {
  on: boolean;
  name: string;
  environment: DbEnvironment;
}

/**
 * プロジェクトから見つけた案に、Docker の画面の案を入れる: 同じ DB（この Mac の中の同じサーバー・同じ DB の名前）の案があればその位置で置き換え、
 * なければ（ワークツリーの db など）最後に足す。同じサーバーでも DB の名前が違う案は残す
 */
export function withPreselect(list: readonly DbImportCandidate[], preselect: DbImportCandidate): DbImportCandidate[] {
  const same = (c: DbImportCandidate) => c.key === preselect.key || (sameLocalServer(c, preselect) && (c.database ?? null) === (preselect.database ?? null));
  const at = list.findIndex(same);
  const rest = list.filter((c) => !same(c));
  if (at < 0) return [...rest, preselect];
  // 置き換える案より前にあるものは同じでないので、at はそのまま rest の位置になる
  return [...rest.slice(0, at), preselect, ...rest.slice(at)];
}

/** 案の初めの選び: まだ登録していないもの（Docker の画面から開いたなら、その DB の案だけ）を取り込む */
export const firstChoiceOf = (c: DbImportCandidate, preselect: DbImportCandidate | null): ImportChoice => ({
  on: preselect ? c.key === preselect.key : c.existing_id === null,
  name: c.name,
  environment: c.environment,
});

/** 初めの選びから何か変えたか（書きかけがあるか。まだ選びのない案は数えない） */
export function isImportWritten(list: readonly DbImportCandidate[], picks: Readonly<Record<string, ImportChoice | undefined>>, preselect: DbImportCandidate | null): boolean {
  return list.some((c) => {
    const pick = picks[c.key];
    if (!pick) return false;
    const first = firstChoiceOf(c, preselect);
    return pick.on !== first.on || pick.name !== first.name || pick.environment !== first.environment;
  });
}
