// フォルダの使用量（本物の補助コマンドは、Swift で作れる Mac でだけ試す。ほかは偽の補助コマンドと du で）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { createDiskMeter } from "./diskUsage";

const MB = 1024 * 1024;

const meterWith = (helper: string | null) => {
  const meter = createDiskMeter({ helper });
  afterTest(() => meter.stop());
  return meter;
};

const write = (file: string, megabytes: number) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 中身が同じだと詰めて置かれることがあるので、ばらばらの中身にする
  fs.writeFileSync(file, Buffer.from(Array.from({ length: megabytes * MB }, (_, i) => (i * 2654435761) >>> 24)));
};

/** 1 行ごとに script を流す偽の補助コマンド（起動のたびに starts へ 1 行足す） */
function fakeHelper(dir: string, script: string) {
  const file = path.join(dir, "helper");
  const starts = path.join(dir, "starts");
  fs.writeFileSync(file, `#!/bin/sh\necho x >> '${starts}'\nwhile read -r line; do\n${script}\ndone\n`, { mode: 0o755 });
  return { file, starts: () => fs.readFileSync(starts, "utf8").trim().split("\n").length };
}

test("補助コマンドがなければ du で測る。除くフォルダは引き、空く量は分からないとする。ないものは 0", async () => {
  const dir = tempDir();
  write(path.join(dir, "a", "one"), 2);
  write(path.join(dir, "skip", "in", "two"), 3);
  const meter = meterWith(null);
  const [all, rest, none] = await Promise.all([meter.measure(dir), meter.measure(dir, [path.join(dir, "skip"), path.join(dir, "skip", "in"), "/usr"]), meter.measure(path.join(dir, "none"))]);
  assert.equal(all.bytes, 5 * MB);
  assert.deepEqual(rest, { bytes: 2 * MB, freeable: null, errors: 0 });
  assert.equal(none.bytes, 0);
  assert.equal((await meter.measure(dir, [dir])).bytes, 0);
});

test("読めないフォルダがあっても、読めた分と、読めなかったことを返す", async () => {
  const dir = tempDir();
  write(path.join(dir, "a", "one"), 1);
  const closed = path.join(dir, "closed");
  fs.mkdirSync(closed, { mode: 0o000 });
  afterTest(() => fs.chmodSync(closed, 0o700));
  assert.deepEqual(await meterWith(null).measure(dir), { bytes: MB, freeable: null, errors: 1 });
});

test("続けて頼んだ分は 1 つの補助コマンドに順に渡し、終わったら残さない", async () => {
  const dir = tempDir();
  const helper = fakeHelper(dir, `echo '{"id":"","bytes":5,"freeable":3,"errors":0}'`);
  const meter = meterWith(helper.file);
  assert.deepEqual(await Promise.all([meter.measure("/usr"), meter.measure("/bin")]), [{ bytes: 5, freeable: 3, errors: 0 }, { bytes: 5, freeable: 3, errors: 0 }]);
  assert.equal(helper.starts(), 1);
});

test("空く量を測れないディスク（APFS でない外付けなど）では、0 とせずに分からないとする", async () => {
  const helper = fakeHelper(tempDir(), `echo '{"id":"","bytes":5,"errors":0}'`);
  assert.deepEqual(await meterWith(helper.file).measure("/usr"), { bytes: 5, freeable: null, errors: 0 });
});

test("補助コマンドが落ちたら 1 回だけ起こし直し、また落ちたら du に替える", async () => {
  const dir = tempDir();
  write(path.join(dir, "data", "one"), 1);
  const helper = fakeHelper(dir, "exit 1");
  const meter = meterWith(helper.file);
  assert.deepEqual(await meter.measure(path.join(dir, "data")), { bytes: MB, freeable: null, errors: 0 });
  await meter.measure(path.join(dir, "data"));
  assert.equal(helper.starts(), 2);
});

test("止めると、測っている途中のものも待っているものも失敗にして、補助コマンドを残さない", async () => {
  const dir = tempDir();
  const meter = createDiskMeter({ helper: fakeHelper(dir, "exec sleep 60").file });
  const results = Promise.allSettled([meter.measure("/usr"), meter.measure("/bin")]);
  await meter.stop();
  assert.deepEqual((await results).map((r) => r.status), ["rejected", "rejected"]);
});

const swift = process.platform === "darwin" && fs.existsSync("/usr/bin/swiftc");

test.runIf(swift)("本物の補助コマンド: 複製で共有している分は空く量に入れず、ハードリンクは 1 回だけ数え、リンクの先へは入らない", async () => {
  const dir = tempDir();
  const helper = path.join(dir, "kickoff-diskusage");
  execFileSync("/usr/bin/swiftc", [path.resolve("native/kickoff-diskusage/main.swift"), "-o", helper], { stdio: "pipe" });
  const data = path.join(dir, "data");
  write(path.join(data, "a", "one"), 4);
  execFileSync("cp", ["-c", path.join(data, "a", "one"), path.join(dir, "clone")]);
  write(path.join(data, "own"), 2);
  fs.linkSync(path.join(data, "own"), path.join(data, "a", "hard"));
  write(path.join(data, "skip", "x"), 1);
  fs.symlinkSync("/usr", path.join(data, "link"));
  const meter = meterWith(helper);
  assert.deepEqual(await meter.measure(data, [path.join(data, "skip")]), { bytes: 6 * MB, freeable: 2 * MB, errors: 0 });
  // もう一方のリンクが外にあれば、消しても空かない
  assert.deepEqual(await meter.measure(path.join(data, "a")), { bytes: 6 * MB, freeable: 0, errors: 0 });
  assert.deepEqual(await meter.measure(path.join(data, "own")), { bytes: 2 * MB, freeable: 0, errors: 0 });
  assert.deepEqual(await meter.measure(path.join(data, "none")), { bytes: 0, freeable: 0, errors: 0 });
}, 60_000);
