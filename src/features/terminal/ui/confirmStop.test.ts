import assert from "node:assert/strict";
import { test } from "vitest";
import { shownCommand } from "./confirmStop";

test("shownCommand: 確かめには最初の行だけを出し、長ければ 60 字で省く", () => {
  assert.equal(shownCommand("node"), "node");
  assert.equal(shownCommand("  docker compose up\nnpm run dev"), "docker compose up");
  assert.equal(shownCommand("x".repeat(60)), "x".repeat(60));
  assert.equal(shownCommand("x".repeat(61)), `${"x".repeat(60)}…`);
});
