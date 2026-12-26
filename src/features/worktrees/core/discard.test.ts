// 外付けのディスクにあるワークツリーを、ゴミ箱に入れるときの置き場
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test, vi } from "vitest";
import type { GitWorktree } from "@shared/foundation/workplace";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { placeFor } from "./discard";
import { outermostOf } from "./placement";

test("違うディスクなら、いちばん外側のワークツリーの隣に置く（中に置くと、続けて外側を消したときに置き場ごと動く）", async () => {
  const [disk, trash] = [tempDir({ real: true }), tempDir({ real: true })];
  const outer = path.join(disk, "outer");
  const inner = path.join(outer, "agents/inner");
  await fs.mkdir(inner, { recursive: true });
  assert.equal(await placeFor(inner, outer, trash), null);
  // 違うディスクはテストで作れないので、ゴミ箱のほうのディスクの番号だけを変える
  const real = fs.stat.bind(fs);
  const spy = vi.spyOn(fs, "stat").mockImplementation((async (file: string) => {
    const stat = await real(file);
    return file === trash ? Object.assign(stat, { dev: stat.dev + 1 }) : stat;
  }) as typeof fs.stat);
  afterTest(() => spy.mockRestore());
  const list = [disk, outer, inner].map((root, i) => ({ root, main: i === 0 }) as GitWorktree);
  assert.equal(outermostOf(inner, list), outer);
  assert.equal(await placeFor(inner, outermostOf(inner, list), trash), path.join(disk, ".kickoff-trash"));
  assert.equal(await placeFor(outer, outermostOf(outer, list), trash), path.join(disk, ".kickoff-trash"));
});
