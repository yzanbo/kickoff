// テストの偽の GitHub のプッシュ先: git@github.com:<持ち主>/<名前>.git へつなぐ ssh の代わりに、手元の裸のリポジトリを動かす
// （プッシュ先の持ち主は URL から読むので、pushurl を手元のフォルダにすると確かめられない）
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tempDir } from "@/foundation/core/testing/tempDir";

export const githubSshUrl = (repo: string) => `git@github.com:${repo}.git`;

/** repos（「持ち主/名前」）の裸のリポジトリを作り、git（作業場所で動かす関数）のリポジトリの ssh をそこへ向ける。リポジトリのフォルダを返す関数を返す */
export function fakeGitHubSsh(git: (...args: string[]) => string, repos: readonly string[]): (repo: string) => string {
  const root = tempDir();
  const dirOf = (repo: string) => path.join(root, `${repo}.git`);
  for (const repo of repos) execFileSync("git", ["init", "-q", "--bare", "-b", "main", dirOf(repo)]);
  const ssh = path.join(tempDir(), "ssh");
  // git は最後の引数に「git-receive-pack 'o/r.git'」の形で渡す
  fs.writeFileSync(ssh, ["#!/bin/sh", `cd '${root}' || exit 1`, "for last; do :; done", 'eval "$last"', ""].join("\n"), { mode: 0o755 });
  git("config", "core.sshCommand", ssh);
  return dirOf;
}
