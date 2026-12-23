import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { onTestFinished, test, vi } from "vitest";
import { expandHome, innermostHolder, isInside, isInsideAnyLoose, realPathLoose, relativeApiPath, toApiPath } from "./paths";
import { tempDir } from "@/foundation/core/testing/tempDir";

test("isInside: 中（自身を含む）か外か。'..' で始まる名前のフォルダは外と見なさない", () => {
  const cases: [string, string, boolean][] = [
    ["/repo", "/repo", true],
    ["/repo/", "/repo", true],
    ["/repo", "/repo/src/a.ts", true],
    ["/repo", "/repo/src/../b.ts", true],
    ["/repo", "/repo/..hidden/x", true],
    ["/repo", "/repo/../other", false],
    ["/repo", "/repo/src/../../x", false],
    ["/repo", "/repo-evil/x", false],
    ["/repo", "/other", false],
    ["/repo", "/", false],
    ["/", "/anything/deep", true],
  ];
  for (const [dir, target, expected] of cases) assert.equal(isInside(dir, target), expected, `${dir} の中: ${target}`);
  // 相対パスはいまのフォルダから
  assert.equal(isInside(process.cwd(), "src"), true);
  assert.equal(isInside(process.cwd(), ".."), false);
});

test("expandHome: ~ と ~/ だけをホームフォルダにする", () => {
  const home = os.homedir();
  assert.equal(expandHome("~"), home);
  assert.equal(expandHome("~/Documents"), path.join(home, "Documents"));
  assert.equal(expandHome("~user/x"), "~user/x");
  assert.equal(expandHome("/tmp/~"), "/tmp/~");
  assert.equal(expandHome("docs"), "docs");
});

test("realPathLoose: あるところまでリンクを解決し、まだないファイルは親から組み立てる", () => {
  const root = tempDir({ real: true });
  fs.mkdirSync(path.join(root, "real"));
  fs.symlinkSync(path.join(root, "real"), path.join(root, "link"));
  assert.equal(realPathLoose(path.join(root, "link")), path.join(root, "real"));
  assert.equal(realPathLoose(path.join(root, "link", "new", "file.md")), path.join(root, "real", "new", "file.md"));
  assert.equal(realPathLoose(path.join(root, "missing", "x")), path.join(root, "missing", "x"));
  assert.ok(path.isAbsolute(realPathLoose("relative/none")));

  // 存在するが読めない親（EPERM 等）がある場合も、たどれる親から組み立てる
  fs.mkdirSync(path.join(root, "real", "sub"));
  const unresolvable = path.join(root, "link", "sub");
  const origRealpathSync = fs.realpathSync;
  const spy = vi.spyOn(fs, "realpathSync").mockImplementation((target, opts) => {
    if (String(target) === unresolvable) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
    return origRealpathSync(target, opts);
  });
  onTestFinished(() => spy.mockRestore());
  assert.equal(realPathLoose(path.join(unresolvable, "a.png")), path.join(root, "real", "sub", "a.png"));
});

test("toApiPath: OS の区切りを「/」にする（macOS の「/」はそのまま、Windows の「\\」は置き換える）", () => {
  assert.equal(toApiPath("src/a b/c.ts", "/"), "src/a b/c.ts");
  // macOS では「\」はファイル名の文字なので変えない
  assert.equal(toApiPath("a\\b.md", "/"), "a\\b.md");
  assert.equal(toApiPath("src\\a b\\c.ts", "\\"), "src/a b/c.ts");
  assert.equal(relativeApiPath("/r", "/r/x/y.md"), "x/y.md");
});

test("innermostHolder: 入っているフォルダのうち、いちばん内側のものと、そこからの相対パス。消えたフォルダは綴りで比べる", () => {
  const base = tempDir({ real: true });
  const [repo, inner, gone] = [path.join(base, "repo"), path.join(base, "repo", "wt"), path.join(base, "gone")];
  fs.mkdirSync(path.join(inner, "app"), { recursive: true });
  const link = path.join(base, "link");
  fs.symlinkSync(inner, link);
  assert.deepEqual(innermostHolder([repo, inner], path.join(inner, "app")), { dir: inner, rel: "app" });
  assert.deepEqual(innermostHolder([repo, inner], path.join(link, "app")), { dir: inner, rel: "app" });
  assert.deepEqual(innermostHolder([repo], repo), { dir: repo, rel: "" });
  assert.equal(innermostHolder([inner], repo), null);
  assert.deepEqual(innermostHolder([repo, gone], path.join(gone, "app")), { dir: gone, rel: "app" });
});

/** 大文字・小文字を区別しないディスクか（区別するディスクでは、綴りの違うパスは別のもの） */
const ignoresCase = fs.existsSync(os.tmpdir().toUpperCase());

test.skipIf(!ignoresCase)("innermostHolder: 大文字・小文字だけが違う綴りも、同じフォルダとして比べる", () => {
  const base = tempDir({ real: true });
  const dir = path.join(base, "Site", "wt");
  fs.mkdirSync(path.join(dir, "app"), { recursive: true });
  assert.deepEqual(innermostHolder([dir], path.join(base, "site", "WT", "app")), { dir, rel: "app" });
});

test("isInsideAnyLoose: どれかのフォルダの中か（そのものも）を、字面とリンクを解いた実体の両方で比べる", () => {
  const real = path.join(tempDir({ real: true }), "守る");
  fs.mkdirSync(path.join(real, "a"), { recursive: true });
  const link = path.join(tempDir({ real: true }), "別名");
  fs.symlinkSync(real, link);
  assert.equal(isInsideAnyLoose([real], path.join(link, "a", "x.md")), true);
  assert.equal(isInsideAnyLoose([link], path.join(real, "a")), true);
  assert.equal(isInsideAnyLoose([real], real), true);
  assert.equal(isInsideAnyLoose([path.join(real, "a")], real), false);
  assert.equal(isInsideAnyLoose([], real), false);
});
