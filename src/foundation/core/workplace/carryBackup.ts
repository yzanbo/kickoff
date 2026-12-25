// 作業場所を移すときに消えては困るコミットを、しばらく Kickoff 専用の参照で指しておく: 持っていった変更の控え（退避（git stash）の一覧はどの作業場所からも消せる）と、移る予約の元
import { randomUUID } from "node:crypto";
import { git } from "./git";

/** refs/kickoff/carry/<作った時刻のミリ秒>/<ID>（時刻を名前に入れ、いつ消すかをほかに覚えない） */
const CARRY_REFS = "refs/kickoff/carry";

/** 移る予約の元のコミット。リモートのブランチが消えると、どこからも指されず、移る前に Git の掃除（gc）で消えることがある。名前の形は上と同じ */
const BASE_REFS = "refs/kickoff/move-base";

export const keepCarryBackup = (repo: string, sha: string, now: number): Promise<void> => keep(repo, CARRY_REFS, sha, now);

export const keepMoveBase = (repo: string, sha: string, now: number): Promise<void> => keep(repo, BASE_REFS, sha, now);

async function keep(repo: string, prefix: string, sha: string, now: number): Promise<void> {
  await git(repo).run(["update-ref", `${prefix}/${now}/${randomUUID()}`, sha]);
}

/**
 * before（ミリ秒）より前に作った専用の参照を消す（退避の一覧は利用者のものなので触らない）。inUse のコミットを指すものは残す
 * （待っている予約は、何日もあとに動くことがある）
 */
export async function dropCarryBackups(repo: string, before: number, inUse: ReadonlySet<string> = new Set()): Promise<void> {
  const refs = await git(repo).lines(["for-each-ref", "--format=%(objectname) %(refname)", `${CARRY_REFS}/`, `${BASE_REFS}/`]);
  for (const [sha, ref] of refs.map((line) => line.split(" "))) if (Number(ref.split("/")[3]) < before && !inUse.has(sha)) await git(repo).run(["update-ref", "-d", ref]);
}
