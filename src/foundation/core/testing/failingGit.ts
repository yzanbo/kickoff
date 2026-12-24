// テスト用の、決まった呼び出しだけが失敗する git（PATH の先頭に置く sh のスクリプト。ほかは本物の git へ渡す）。テストからだけ使う
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { vi } from "vitest";
import { tempDir } from "./tempDir";

/** patterns（sh の case の型。引数を空白でつないだ文に当てる。例 `for-each-ref*`）に当たる git を失敗させる。返す関数を呼ぶと、また通すようになる */
export function failingGit(...patterns: string[]): () => void {
  const real = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const bin = tempDir();
  const broken = path.join(bin, "broken");
  fs.writeFileSync(broken, "");
  const cases = patterns.map((pattern) => `  ${pattern}) echo 'fatal: テストで失敗させた' >&2; exit 128 ;;`);
  const lines = ["#!/bin/sh", `if [ -e '${broken}' ]; then case "$*" in`, ...cases, "esac; fi", `exec '${real}' "$@"`];
  fs.writeFileSync(path.join(bin, "git"), `${lines.join("\n")}\n`, { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH ?? ""}`);
  return () => fs.rmSync(broken, { force: true });
}

/** pattern（sh の case の型）に当たる git を初めて動かす直前に、sh の文 script を 1 回だけ流す（調べてから動かすまでの間に、ほかの作業場所が割り込んだところを作る。script の中の git は本物） */
export function beforeGit(pattern: string, script: string): void {
  const real = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const bin = tempDir();
  const waiting = path.join(bin, "waiting");
  fs.writeFileSync(waiting, "");
  const lines = ["#!/bin/sh", `git() { '${real}' "$@"; }`, `if [ -e '${waiting}' ]; then case "$*" in ${pattern}) mv '${waiting}' '${waiting}.done'; ( ${script} ) >&2 ;; esac; fi`, `exec '${real}' "$@"`];
  fs.writeFileSync(path.join(bin, "git"), `${lines.join("\n")}\n`, { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH ?? ""}`);
}
