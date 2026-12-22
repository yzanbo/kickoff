import assert from "node:assert/strict";
import { test } from "vitest";
import { createWindowBus } from "./windowBus";
import { createWindowRequests } from "./windowRequests";

/** いくつかのウィンドウをつなぐ偽の通り道（自分には届かない。join したウィンドウだけに届く） */
function fakeWindows() {
  type Listener = (e: MessageEvent<{ type: string; payload: unknown }>) => void;
  const windows: { listeners: Listener[] }[] = [];
  const sent: string[] = [];
  return {
    sent,
    join() {
      const self = { listeners: [] as Listener[] };
      windows.push(self);
      return createWindowBus({
        postMessage: (data) => {
          const message = data as { type: string; payload: unknown };
          sent.push(message.type);
          for (const w of windows) if (w !== self) for (const l of w.listeners) l({ data: message } as MessageEvent<{ type: string; payload: unknown }>);
        },
        addEventListener: (_type, l) => void self.listeners.push(l),
      });
    },
  };
}

test("もう受けているウィンドウは、頼んだその場で開く（宛先・種類の違うウィンドウは開かない）", () => {
  const windows = fakeWindows();
  const requests = createWindowRequests<string>("docs", windows.join());
  const got: string[] = [];
  createWindowRequests<string>("docs", windows.join()).receive("1", (b) => void got.push(`1:${b}`));
  createWindowRequests<string>("docs", windows.join()).receive("2", (b) => void got.push(`2:${b}`));
  createWindowRequests<string>("related", windows.join()).receive("1", (b) => void got.push(`related:${b}`));
  requests.send("1", "a.md");
  assert.deepEqual(got, ["1:a.md"]);
});

test("開いたばかりのウィンドウには、受け取れるようになったら頼んだ順に送り直す。受け取った・外した頼みは送り直さない", () => {
  const windows = fakeWindows();
  const requests = createWindowRequests<string>("docs", windows.join());
  requests.send("1", "a.md");
  requests.send("1", "b.md").settle();
  requests.send("1", "c.md");
  const got: string[] = [];
  const target = createWindowRequests<string>("docs", windows.join());
  const stop = target.receive("1", (b) => void got.push(b));
  assert.deepEqual(got, ["a.md", "c.md"]);
  // 開き直しても、受け取ったものは届かない
  stop();
  target.receive("1", (b) => void got.push(`もう一度 ${b}`));
  assert.deepEqual(got, ["a.md", "c.md"]);
});

test("同じ頼みが 2 回届いても、開くのは 1 回（受け取ったとは毎回返す）", () => {
  const windows = fakeWindows();
  const sender = windows.join();
  const got: unknown[] = [];
  createWindowRequests("docs", windows.join()).receive("1", (b) => void got.push(b));
  const request = { name: "docs", to: "1", id: "x", body: "a.md" };
  sender.post("windowRequest", request);
  sender.post("windowRequest", request);
  assert.deepEqual(got, ["a.md"]);
  assert.equal(windows.sent.filter((t) => t === "windowRequestTaken").length, 2);
});

test("taken: 宛先が受け取って開いたあとに済む（まだ受け取れないウィンドウを待つ間は済まない）", async () => {
  const windows = fakeWindows();
  const sent = createWindowRequests<string>("docs", windows.join()).send("1", "a.md");
  const log: string[] = [];
  void sent.taken.then(() => log.push("taken"));
  await Promise.resolve();
  assert.equal(log.length, 0);
  createWindowRequests<string>("docs", windows.join()).receive("1", (b) => void log.push(`open ${b}`));
  await sent.taken;
  assert.deepEqual(log, ["open a.md", "taken"]);
});

test("宛先が断ったら taken は false。送り直しても、断ったままにする", async () => {
  const windows = fakeWindows();
  const sent = createWindowRequests<string>("docs", windows.join()).send("1", "a.md");
  let opened = 0;
  createWindowRequests<string>("docs", windows.join()).receive("1", () => {
    opened++;
    return false;
  });
  assert.equal(await sent.taken, false);
  assert.equal(opened, 1);
});

test("settle: 受け取られないまま外したら taken は false で済み、あとから受け始めても届かない", async () => {
  const windows = fakeWindows();
  const sent = createWindowRequests<string>("docs", windows.join()).send("1", "a.md");
  sent.settle();
  assert.equal(await sent.taken, false);
  const got: string[] = [];
  createWindowRequests<string>("docs", windows.join()).receive("1", (b) => void got.push(b));
  assert.deepEqual(got, []);
});
