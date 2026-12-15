import assert from "node:assert/strict";
import { test } from "vitest";
import { createChatSelectionTracker } from "./chatSelectionModel";

test("中央のチャット: 起動時の初期値では発火せず、別のチャットへ移ったときだけ発火する", () => {
  const tracker = createChatSelectionTracker();
  tracker.init(10, new Map());

  // 同じチャットでは発火しない
  assert.deepEqual(tracker.onRoute({ chatId: 10, projectId: 1 }), { changed: false });

  // 別のチャットへ移ると発火する
  assert.deepEqual(tracker.onRoute({ chatId: 20, projectId: 1 }), {
    changed: true,
    selection: { seq: 1, chatId: 20, projectId: 1, source: "main" },
  });

  // ボードなどチャット以外へ移ると null になり、元のチャットを開き直すと新しく発火する
  assert.deepEqual(tracker.onRoute(null), { changed: true, selection: null });
  assert.deepEqual(tracker.onRoute({ chatId: 20, projectId: 1 }), {
    changed: true,
    selection: { seq: 2, chatId: 20, projectId: 1, source: "main" },
  });
});

test("右の欄の子チャット: 表示中の親でタブを開いた・切り替えたときだけ発火し、非表示の親では発火しない", () => {
  const tracker = createChatSelectionTracker();
  tracker.init(10, new Map([[10, null]]));

  // 非表示の親の右の欄が変わっても発火しない
  assert.deepEqual(tracker.onSidePanelChange(99, { chatId: 991, projectId: 1 }, false), { changed: false });

  // 表示中の親の右の欄で子チャットを開くと発火する
  assert.deepEqual(tracker.onSidePanelChange(10, { chatId: 101, projectId: 1 }, true), {
    changed: true,
    selection: { seq: 1, chatId: 101, projectId: 1, source: "side" },
  });

  // 同じ子チャットのままなら再発火しない
  assert.deepEqual(tracker.onSidePanelChange(10, { chatId: 101, projectId: 1 }, true), { changed: false });

  // 別の子チャットタブに切り替えると発火する
  assert.deepEqual(tracker.onSidePanelChange(10, { chatId: 102, projectId: 1 }, true), {
    changed: true,
    selection: { seq: 2, chatId: 102, projectId: 1, source: "side" },
  });

  // 右の欄を閉じた・チャット以外のタブに替えると選択がクリアされる
  assert.deepEqual(tracker.onSidePanelChange(10, null, true), { changed: true, selection: null });
});

test("親を開いてから子チャットを右の欄に出す操作は、子を 1 回だけ切り替え対象にする", () => {
  const tracker = createChatSelectionTracker();
  tracker.init(10, new Map());

  // 未表示の親 20 の子 201 を右の欄で開く操作
  tracker.markPendingSideChild({ rootId: 20, chatId: 201, projectId: 1 });
  // openTab が先に走っても pending の間は発火しない
  assert.deepEqual(tracker.onSidePanelChange(20, { chatId: 201, projectId: 1 }, false), { changed: false });
  // 親 20 へのルート着地時に親ではなく子 201 が 1 回だけ発火する
  assert.deepEqual(tracker.onRoute({ chatId: 20, projectId: 1 }, { chatId: 201, projectId: 1 }), {
    changed: true,
    selection: { seq: 1, chatId: 201, projectId: 1, source: "side" },
  });
  // そのあと右の欄が同じ子 201 のまま通知されても重複発火しない
  assert.deepEqual(tracker.onSidePanelChange(20, { chatId: 201, projectId: 1 }, true), { changed: false });
});

test("同じ URL の親に対して子チャットを開く予約が来た場合も onReopen で子を 1 回だけ発火し、直後の onSidePanelChange で二重発火しない", () => {
  const tracker = createChatSelectionTracker();
  tracker.init(20, new Map());

  tracker.markPendingSideChild({ rootId: 20, chatId: 201, projectId: 1 });
  assert.deepEqual(tracker.onReopen({ chatId: 20, projectId: 1 }), {
    changed: true,
    selection: { seq: 1, chatId: 201, projectId: 1, source: "side" },
  });
  // openTab により直後に同期で右の欄のパネル変化が来ても同じ子を再発火しない
  assert.deepEqual(tracker.onSidePanelChange(20, { chatId: 201, projectId: 1 }, true), { changed: false });
});

test("起動直後は同じ親チャットへの onReopen で発火せず、子チャット選択後なら親への onReopen で親へ戻る", () => {
  const tracker = createChatSelectionTracker();
  tracker.init(10, new Map([[10, null]]));

  // リロード直後に同じ親チャット 10 を開き直しても発火しない
  assert.deepEqual(tracker.onReopen({ chatId: 10, projectId: 1 }), { changed: false });
  assert.equal(tracker.current(), null);

  // 右の欄で子チャット 101 を選んだあとは、親 10 への onReopen で親 10 に戻る
  assert.deepEqual(tracker.onSidePanelChange(10, { chatId: 101, projectId: 1 }, true), {
    changed: true,
    selection: { seq: 1, chatId: 101, projectId: 1, source: "side" },
  });
  assert.deepEqual(tracker.onReopen({ chatId: 10, projectId: 1 }), {
    changed: true,
    selection: { seq: 2, chatId: 10, projectId: 1, source: "main" },
  });
});

test("昔の子チャットが開いたままの親を普通に開いたときは親だけを発火し、あとからその子を開き直すと子へ切り替わる", () => {
  const tracker = createChatSelectionTracker();
  tracker.init(10, new Map());

  // 親 20 には昔開いた子 201 が残っている状態で、普通に親 20 を中央で開く
  assert.deepEqual(tracker.onRoute({ chatId: 20, projectId: 1 }, { chatId: 201, projectId: 1 }), {
    changed: true,
    selection: { seq: 1, chatId: 20, projectId: 1, source: "main" },
  });
  // 右の欄はすでに 201 なのでパネル変化は起きない
  assert.deepEqual(tracker.onSidePanelChange(20, { chatId: 201, projectId: 1 }, true), { changed: false });

  // 改めて子 201 を開く操作をすると、直前が親 20 なので子 201 が発火する
  assert.deepEqual(tracker.onSideChildOpenedWhileShown(20, { chatId: 201, projectId: 1 }), {
    changed: true,
    selection: { seq: 2, chatId: 201, projectId: 1, source: "side" },
  });
  // すでに直前が子 201 なら再発火しない
  assert.deepEqual(tracker.onSideChildOpenedWhileShown(20, { chatId: 201, projectId: 1 }), { changed: false });

  // そのあとサイドバーなどから親 20 を開き直すと、直前が子 201 なので親 20 に戻る
  assert.deepEqual(tracker.onReopen({ chatId: 20, projectId: 1 }), {
    changed: true,
    selection: { seq: 3, chatId: 20, projectId: 1, source: "main" },
  });
  // すでに親 20 が選択済みなら再度の onReopen では発火しない
  assert.deepEqual(tracker.onReopen({ chatId: 20, projectId: 1 }), { changed: false });
});

test("中央で別のチャットを選択中に無関係な親の右の欄が閉じても、中央の選択をクリアしない", () => {
  const tracker = createChatSelectionTracker();
  tracker.init(10, new Map([[10, { chatId: 101, projectId: 1 }]]));

  // 中央を 20 に切り替え
  assert.deepEqual(tracker.onRoute({ chatId: 20, projectId: 1 }, null), {
    changed: true,
    selection: { seq: 1, chatId: 20, projectId: 1, source: "main" },
  });
  // 親 10 の右の欄が閉じても 20 の選択は残る
  assert.deepEqual(tracker.onSidePanelChange(10, null, true), { changed: false });
  assert.deepEqual(tracker.current(), { seq: 1, chatId: 20, projectId: 1, source: "main" });
});
