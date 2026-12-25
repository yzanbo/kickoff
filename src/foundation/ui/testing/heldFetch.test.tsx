import { expect, test, vi } from "vitest";
import { heldResponse } from "./heldFetch";

const ends: string[] = [];

test("偽の時計のまま、答えの返らない読み込みを残して終わる", () => {
  vi.useFakeTimers();
  heldResponse().catch((e: Error) => ends.push(e.message));
});

test("前のテストの読み込みは、片付けのときに失敗で終わっている", () => {
  expect(ends).toEqual(["テストが終わった"]);
});
