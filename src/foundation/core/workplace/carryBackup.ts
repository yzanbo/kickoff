// 持っていった変更の控え。退避（git stash）の一覧はどの作業場所からも消せるので、同じコミットを Kickoff 専用の参照でも指しておく
import { randomUUID } from "node:crypto";
import { git } from "./git";

/** refs/kickoff/carry/<作った時刻のミリ秒>/<ID>（時刻を名前に入れ、いつ消すかをほかに覚えない） */
const CARRY_REFS = "refs/kickoff/carry";

export async function keepCarryBackup(repo: string, sha: string, now: number): Promise<void> {
  await git(repo).run(["update-ref", `${CARRY_REFS}/${now}/${randomUUID()}`, sha]);
}

/** before（ミリ秒）より前に作った専用の参照を消す（退避の一覧は利用者のものなので触らない） */
export async function dropCarryBackups(repo: string, before: number): Promise<void> {
  const refs = await git(repo).lines(["for-each-ref", "--format=%(refname)", `${CARRY_REFS}/`]);
  for (const ref of refs) if (Number(ref.split("/")[3]) < before) await git(repo).run(["update-ref", "-d", ref]);
}
