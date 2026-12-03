import assert from "node:assert/strict";
import { test } from "vitest";
import { resetLostText } from "./resetModel";

test("リセットで外れるコミットの文: なければ添えず、あれば数と件名・ゴミ箱に残ること・コミットしていない変更は残らないことを書く", () => {
  assert.equal(resetLostText({ lost: 0, lost_commits: [] }), null);
  const text = resetLostText({ lost: 12, lost_commits: [{ hash: "abcdef1234", subject: "b を足す" }, { hash: "1234567890", subject: "a を足す" }] });
  assert.equal(
    text,
    "どのブランチからもたどれなくなるコミットが 12 件あります。\n・abcdef1 b を足す\n・1234567 a を足す\nほか 10 件\nこれらは Kickoff のゴミ箱に 3 日残り、「元に戻す」で、これらを指すブランチを作り直せます（ハードで捨てるコミットしていない変更は残りません）。",
  );
});
