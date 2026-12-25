import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { loadActiveChats } from "@/features/chat/ui/testing";
import { confirmWorkplaceMove, moveChatWorkplace, workplaceMoveBlock } from "./moveWorkplace";
import { storage } from "./storage";

installMemoryStorage();

function makeCheck(patch: Partial<WorkplaceMoveCheck> = {}): WorkplaceMoveCheck {
  return {
    changes: [],
    submodules: [],
    terminals: [],
    reserved: [],
    blocked: null,
    missing: false,
    ...patch,
  };
}

test("移動確認: 既定はダイアログと「次回以降表示しない」を出し、チェックせずに実行すれば設定はそのまま", async () => {
  const asked = answerConfirm(false);
  const res = await confirmWorkplaceMove({ kind: "new", branch: "task/0118", base: null }, makeCheck(), makeChat(1, { provider: "gemini" }));
  assert.deepEqual(res, { carry: false });
  assert.equal(asked.length, 1);
  const req = asked[0];
  assert.equal(req?.kind, "confirm");
  if (req?.kind === "confirm") {
    assert.equal(req.title, "作業場所を 新しいワークツリー（task/0118） に移しますか");
    assert.equal(req.confirmLabel, "移す");
    assert.match(req.message ?? "", /新しい会話にして、これまでの会話の記録を引き継ぎます/);
    assert.deepEqual(
      req.checks?.map((c) => c.label),
      ["次回以降表示しない（設定の「チャット」で戻せます）"],
    );
  }
  assert.equal(readSetting(storage.settings.confirmMove), true);
});

test("移動確認: キャンセルなら null で、チェックしていても設定は変えない", async () => {
  const asked = answerConfirm({ ok: false, checked: true });
  const res = await confirmWorkplaceMove({ kind: "main" }, makeCheck(), makeChat(1));
  assert.equal(res, null);
  assert.equal(asked.length, 1);
  assert.equal(readSetting(storage.settings.confirmMove), true);
});

test("移動確認: 「次回以降表示しない」にチェックして実行すると以後は確認せず、設定を戻せば再び確認する", async () => {
  answerConfirm(true);
  assert.deepEqual(await confirmWorkplaceMove({ kind: "new", branch: "feat/a", base: null }, makeCheck(), makeChat(1)), { carry: false });
  assert.equal(readSetting(storage.settings.confirmMove), false);

  const skipped = answerConfirm(null);
  assert.deepEqual(await confirmWorkplaceMove({ kind: "main" }, makeCheck(), makeChat(1)), { carry: false });
  assert.deepEqual(await confirmWorkplaceMove({ kind: "existing", path: "/repo-wt" }, makeCheck({ changes: ["a.ts"] }), makeChat(1), "feat/b"), { carry: false });
  assert.equal(skipped.length, 0);

  writeSetting(storage.settings.confirmMove, true);
  const reopened = answerConfirm(false);
  assert.deepEqual(await confirmWorkplaceMove({ kind: "main" }, makeCheck(), makeChat(1)), { carry: false });
  assert.equal(reopened.length, 1);
});

test("移動確認: 「次回以降表示しない」が有効でも、新しいワークツリーへ移すときに変更があれば持ち出し確認を出し、次回以降表示しないは付けない", async () => {
  writeSetting(storage.settings.confirmMove, false);
  const files = Array.from({ length: 13 }, (_, i) => `file-${i + 1}.ts`);

  const askedCarry = answerConfirm(true);
  assert.deepEqual(await confirmWorkplaceMove({ kind: "new", branch: "feat/carry", base: null }, makeCheck({ changes: files }), makeChat(1)), { carry: true });
  assert.equal(askedCarry.length, 1);
  const req = askedCarry[0];
  assert.equal(req?.kind, "confirm");
  if (req?.kind === "confirm") {
    assert.match(req.message ?? "", /コミットしていない変更が 13 ファイルあります/);
    assert.match(req.message ?? "", /・ほか 1 件/);
    assert.deepEqual(
      req.checks?.map((c) => c.label),
      ["コミットしていない変更も持っていく"],
    );
  }
  assert.equal(readSetting(storage.settings.confirmMove), false);

  answerConfirm(false);
  assert.deepEqual(await confirmWorkplaceMove({ kind: "new", branch: "feat/keep", base: null }, makeCheck({ changes: ["a.ts"] }), makeChat(1)), { carry: false });

  answerConfirm(null);
  assert.equal(await confirmWorkplaceMove({ kind: "new", branch: "feat/cancel", base: null }, makeCheck({ changes: ["a.ts"] }), makeChat(1)), null);
});

test("移動確認: サブモジュールの中の変更は、持っていけずに残ると書く。それだけなら、持っていくかを聞かない", async () => {
  writeSetting(storage.settings.confirmMove, true);
  const place = { kind: "new", branch: "feat/sub", base: null } as const;
  const both = answerConfirm(true);
  assert.deepEqual(await confirmWorkplaceMove(place, makeCheck({ changes: ["a.ts"], submodules: ["lib"] }), makeChat(1)), { carry: true });
  assert.match(both[0]?.kind === "confirm" ? (both[0].message ?? "") : "", /1 ファイルあります[\s\S]*元の作業場所に残します: lib/);
  const only = answerConfirm(false);
  assert.deepEqual(await confirmWorkplaceMove(place, makeCheck({ submodules: ["lib"] }), makeChat(1)), { carry: false });
  const req = only[0];
  assert.ok(req?.kind === "confirm");
  assert.match(req.message ?? "", /^中の別の Git リポジトリ（サブモジュールなど）の変更は持っていけないので、元の作業場所に残します: lib。/);
  assert.equal(req.checks?.some((c) => c.label.includes("持っていく")), false);
});

test("移動確認: 既存ワークツリーへの変更残り・稼働中ターミナル・フォルダ欠損を本文に添え、環境整備チャットは移せない", async () => {
  const asked = answerConfirm(false);
  const res = await confirmWorkplaceMove(
    { kind: "existing", path: "/repo-wt" },
    makeCheck({
      changes: ["a.ts", "b.ts"],
      terminals: [{ title: "dev", command: "npm run dev" }],
      missing: true,
    }),
    makeChat(1, { provider: "claude" }),
    "feat/wt",
  );
  assert.deepEqual(res, { carry: false });
  const req = asked[0];
  assert.equal(req?.kind, "confirm");
  if (req?.kind === "confirm") {
    assert.equal(req.title, "作業場所を ワークツリー（feat/wt） に移しますか");
    assert.match(req.message ?? "", /コミットしていない変更が 2 ファイル残ります/);
    assert.match(req.message ?? "", /フォルダが見つからないので/);
    assert.match(req.message ?? "", /ターミナル 1（npm run dev など）/);
  }
  assert.equal(workplaceMoveBlock(makeChat(1)), null);
  assert.equal(workplaceMoveBlock(makeChat(1, { status: "running" })), null, "作業中でも予約できる");
  assert.match(workplaceMoveBlock(makeChat(1, { untracked_only: true })) ?? "", /実行環境を整えるチャット/);
});

test("行き先を変えない指定（keepPlace）: 移す先でほかのチャットが作業中なら［このまま送る］だけを聞き、やめたら移さない。送るなら、選んだワークツリーへ移す", async () => {
  const chat = makeChat(2);
  await loadActiveChats([makeChat(1, { worktree_path: "/repo-wt", status: "running" }), chat]);
  const calls: { method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
      return Response.json(init?.method === "POST" ? chat : makeCheck());
    }),
  );
  const move = () => moveChatWorkplace(chat, { kind: "existing", path: "/repo-wt" }, "repo-wt · task/0137", { keepPlace: true });

  const cancelled = answerConfirm(null);
  assert.equal(await move(), false);
  assert.deepEqual(cancelled.map((r) => r.kind === "confirm" && r.confirmLabel), ["このまま送る"]);
  assert.deepEqual(calls, []);

  const asked = answerConfirm(false);
  assert.equal(await move(), true);
  assert.deepEqual(asked.map((r) => r.title), ["この作業場所では、ほかのチャットが作業中です", "作業場所を ワークツリー（repo-wt · task/0137） に移しますか"]);
  assert.deepEqual(calls.at(-1), { method: "POST", body: { worktree_path: "/repo-wt" } });
});

test("新しいワークツリーへ移す: 選んだ元を一緒に送る。変更を持っていけるときの確かめには、ぶつかることがあると書く", async () => {
  const chat = makeChat(2);
  await loadActiveChats([chat]);
  const bodies: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (typeof init?.body === "string") bodies.push(JSON.parse(init.body));
      return Response.json(init?.method === "POST" ? { chat, carry: null } : makeCheck({ changes: ["a.ts"] }));
    }),
  );
  const asked = answerConfirm(true);
  const base = { kind: "branch", ref: "refs/heads/task/0136" } as const;
  assert.equal(await moveChatWorkplace(chat, { kind: "new", branch: "task/0137", base }), true);
  assert.match(asked[0]?.message ?? "", /ぶつかることがあります/);
  assert.deepEqual(bodies, [{ worktree_path: null, new_worktree_branch: "task/0137", new_worktree_base: base, carry: true }]);
});

test("作業中のチャットは予約になる: 変更が 0 件でも・確かめを省く設定でも、移るときの変更を持っていくかを聞き、同じ場所で作業中のほかのチャットを知らせる", async () => {
  writeSetting(storage.settings.confirmMove, false);
  const chat = makeChat(2, { status: "running" });
  await loadActiveChats([makeChat(1, { title: "となり", status: "running" }), chat]);
  const place = { kind: "new", branch: "task/0145", base: null } as const;
  const asked = answerConfirm(true);
  assert.deepEqual(await confirmWorkplaceMove(place, makeCheck(), chat), { carry: true });
  const req = asked[0];
  assert.ok(req?.kind === "confirm");
  assert.deepEqual([req.title, req.confirmLabel, req.checks?.map((c) => c.label)], ["作業が終わったら、作業場所を 新しいワークツリー（task/0145） に移しますか", "予約する", ["移るときにある、コミットしていない変更も持っていく"]]);
  assert.match(req.message ?? "", /「となり」も作業中です/);
  // 元のフォルダがなければ、持っていくかは聞かない
  const skipped = answerConfirm(null);
  assert.deepEqual(await confirmWorkplaceMove(place, makeCheck({ missing: true }), chat), { carry: false });
  assert.equal(skipped.length, 0);
});
