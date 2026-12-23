import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { BusEvent, BusInput } from "@shared/foundation/contract";
import { Bus, type BusStage } from "./bus";

const event = (id: number): BusInput => ({ type: "project_deleted", id });

test("Bus: 工程は登録の順に通り、受け取った工程があとで流したものは次の工程から通って配られる", () => {
  const bus = new Bus();
  const seen: BusEvent[] = [];
  const order: string[] = [];
  bus.subscribe((e) => seen.push(e));
  let held: BusInput | null = null;
  let emitHeld: ((e: BusInput) => void) | null = null;
  const holder: BusStage = {
    accept(e, later) {
      order.push(`holder:${e.type}`);
      if (e.type !== "project_deleted" || e.id !== 1) return false;
      held = e;
      emitHeld = later;
      return true;
    },
    flush() {
      if (held) emitHeld?.(held);
      held = null;
    },
  };
  const counter: BusStage = {
    accept(e) {
      order.push(`counter:${e.type}`);
      return false;
    },
    track: (e) => (e.type === "project_deleted" ? { ...e, id: e.id * 10 } : (e as BusEvent)),
  };
  bus.use(holder);
  bus.use(counter);
  bus.publish(event(1));
  bus.publish(event(2));
  assert.deepEqual(seen, [{ type: "project_deleted", id: 20 }]);
  bus.flush();
  assert.deepEqual(seen, [
    { type: "project_deleted", id: 20 },
    { type: "project_deleted", id: 10 },
  ]);
  // 受け取ったものを流すときは、受け取った工程の次（counter）から通す
  assert.deepEqual(order, ["holder:project_deleted", "holder:project_deleted", "counter:project_deleted", "counter:project_deleted"]);
});

test("Bus: 工程がなければそのまま配り、購読をやめたら届かない", () => {
  const bus = new Bus();
  const seen: BusEvent[] = [];
  const off = bus.subscribe((e) => seen.push(e));
  assert.equal(bus.listenerCount(), 1);
  bus.publish(event(3));
  off();
  bus.publish(event(4));
  assert.deepEqual(seen, [{ type: "project_deleted", id: 3 }]);
  assert.equal(bus.listenerCount(), 0);
});

test("Bus.hold: 出た知らせをためて、終わったら出た順に配る。投げたら捨てる", () => {
  const bus = new Bus();
  const seen: BusEvent[] = [];
  bus.subscribe((e) => seen.push(e));
  const result = bus.hold(() => {
    bus.publish(event(1));
    bus.publish(event(2));
    assert.deepEqual(seen, []);
    return "済んだ";
  });
  assert.equal(result, "済んだ");
  assert.deepEqual(seen, [event(1), event(2)]);
  const failing = () => {
    bus.publish(event(3));
    throw new Error("失敗");
  };
  assert.throws(() => bus.hold(failing), /失敗/);
  // 捨てたあとは、ふつうにすぐ配る
  bus.publish(event(4));
  assert.deepEqual(seen, [event(1), event(2), event(4)]);
});

test("Bus.hold: 入れ子は外側が終わってから配り、内側だけの失敗は内側の分だけを捨てる", () => {
  const bus = new Bus();
  const seen: BusEvent[] = [];
  bus.subscribe((e) => seen.push(e));
  const failing = () => {
    bus.publish(event(3));
    throw new Error("内側");
  };
  bus.hold(() => {
    bus.publish(event(1));
    bus.hold(() => bus.publish(event(2)));
    assert.throws(() => bus.hold(failing), /内側/);
    bus.publish(event(4));
    assert.deepEqual(seen, []);
  });
  assert.deepEqual(seen, [event(1), event(2), event(4)]);
});

test("Bus.hold: 受け手が投げても残りを配って結果を返す。待つ処理は断る", () => {
  const bus = new Bus();
  const seen: BusEvent[] = [];
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => logged.mockRestore());
  bus.subscribe((e) => {
    if (e.type === "project_deleted" && e.id === 1) throw new Error("受け手");
    seen.push(e);
  });
  const result = bus.hold(() => {
    bus.publish(event(1));
    bus.publish(event(2));
    return 7;
  });
  assert.deepEqual([result, seen, logged.mock.calls.length], [7, [event(2)], 1]);
  assert.throws(() => bus.hold(() => Promise.resolve()), /同期/);
});
