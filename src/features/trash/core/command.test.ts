import { test } from "vitest";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { installTrashCommand, trashCommandEnv, trashKeepEnv } from "./command";

test("trashCommandEnv: コマンドのフォルダを PATH の前に足し、置き場・チャット・コマンドの場所を渡す", () => {
  const env = trashCommandEnv({ path: "/data/bin/kickoff-trash", dir: "/data/trash" }, 12, "/usr/bin:/bin");
  assert.deepEqual(env, { PATH: "/data/bin:/usr/bin:/bin", KICKOFF_TRASH_DIR: "/data/trash", KICKOFF_CHAT_ID: "12", KICKOFF_TRASH: "/data/bin/kickoff-trash" });
  assert.equal(trashCommandEnv({ path: "/d/bin/kickoff-trash", dir: "/d/trash" }, 1, "").PATH, "/d/bin");
});

test("kickoff-trash は置き場の上（AI の砂場が中を見ることも止める Kickoff の保存先）をたどらない: mkdir -p を使わず、まだない置き場もそれだけを作る", async () => {
  const data = tempDir({ real: true });
  const bin = await installTrashCommand(path.join(data, "bin"));
  // mkdir -p を断る mkdir を前に置く（-p は上のフォルダを 1 つずつ確かめるので、砂場の中では保存先で止まる）
  const shim = tempDir({ real: true });
  fs.writeFileSync(path.join(shim, "mkdir"), '#!/bin/sh\nfor a in "$@"; do [ "$a" = "-p" ] && { echo "mkdir -p は使えません" >&2; exit 1; }; done\nexec /bin/mkdir "$@"\n', { mode: 0o755 });
  const work = tempDir({ real: true });
  fs.writeFileSync(path.join(work, "a.txt"), "a");
  const dir = path.join(data, "trash");
  const env = { ...process.env, ...trashCommandEnv({ path: bin, dir }, 3, `${shim}:/usr/bin:/bin`) };
  const out = execFileSync("sh", ["-c", "kickoff-trash a.txt"], { cwd: work, env, encoding: "utf8" });
  assert.match(out, /Kickoff のゴミ箱に入れました/);
  const [id] = fs.readdirSync(dir);
  assert.equal(fs.readFileSync(path.join(dir, id, "item", "a.txt"), "utf8"), "a");
  assert.equal(fs.readFileSync(path.join(dir, id, "origin"), "utf8"), path.join(work, "a.txt"));
});

test("kickoff-trash は渡されたフォルダと、それを中に持つフォルダを断り、中のものは入れる（大文字・小文字の違いや相対パスでも当たる）", async () => {
  const data = tempDir({ real: true });
  const bin = await installTrashCommand(path.join(data, "bin"));
  const work = tempDir({ real: true });
  const inner = path.join(work, "ノート 1", "_box", "中");
  fs.mkdirSync(inner, { recursive: true });
  const keep = [path.join(work, "まだない"), path.join(work, "ノート 1", "_box")];
  const env = { ...process.env, ...trashCommandEnv({ path: bin, dir: path.join(data, "trash") }, 3, "/usr/bin:/bin"), ...trashKeepEnv(keep) };
  const run = (arg: string) => spawnSync("sh", ["-c", 'kickoff-trash "$1"', "sh", arg], { cwd: work, env, encoding: "utf8" });
  // 大文字・小文字を区別しないディスクだけで確かめる
  const upper = fs.existsSync(path.join(work, "ノート 1", "_BOX")) ? ["ノート 1/_BOX"] : [];
  for (const arg of ["ノート 1/_box", "ノート 1/_box/", "./ノート 1/../ノート 1/_box", "ノート 1", ...upper]) {
    const refused = run(arg);
    assert.equal(refused.status, 1, arg);
    assert.match(refused.stderr, /Kickoff が使うフォルダ/, arg);
  }
  assert.equal(fs.existsSync(inner), true);
  assert.equal(run("ノート 1/_box/中").status, 0);
  assert.equal(fs.existsSync(inner), false);
  assert.deepEqual(trashKeepEnv([]), {});
});
