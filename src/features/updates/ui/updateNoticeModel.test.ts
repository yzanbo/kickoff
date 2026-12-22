import assert from "node:assert/strict";
import { test } from "vitest";
import type { UpdateState } from "@shared/updates/types";
import { noticeOf, showsBadge } from "./updateNoticeModel";

const states: UpdateState[] = [
  { kind: "idle" },
  { kind: "checking", previous: { kind: "idle" } },
  { kind: "latest" },
  { kind: "unreachable" },
  { kind: "downloading", version: "0.1.0-beta.2", percent: 42.7 },
  { kind: "ready", version: "0.1.0-beta.2" },
  { kind: "waiting", version: "0.1.0-beta.2", running: 2, recording: false },
  { kind: "confirming", version: "0.1.0-beta.2", quiet: false },
  { kind: "held", version: "0.1.0-beta.2" },
  { kind: "installing", version: "0.1.0-beta.2" },
  { kind: "failed", version: "0.1.0-beta.2" },
];

test("noticeOf: 様子ごとの知らせの文とボタン", () => {
  const view = states.map((s) => {
    const b = noticeOf(s, "0.1.0-beta.1");
    return b && `${b.tone} | ${b.text} | ${b.percent ?? "-"} | ${b.actions.join(",")}`;
  });
  assert.deepEqual(view, [
    null,
    "info | 新しいバージョンを確かめています… | - | ",
    "info | 最新のバージョンです（0.1.0-beta.1） | - | ",
    "error | 新しいバージョンを確かめられませんでした。ネットワークを確かめて、もう一度試してください | - | ",
    "info | 新しいバージョン 0.1.0-beta.2 をダウンロードしています（42%） | 42.7 | ",
    "info | 新しいバージョン 0.1.0-beta.2 があります | - | install,skip,notes",
    "info | 作業が終わったら開き直します（作業中のチャット 2 件） | - | cancel",
    "info | 保存していない変更を確かめています… | - | ",
    "info | 保存していない変更があるので、更新を待っています。保存してから、もう一度押してください | - | install,cancel",
    "info | 新しいバージョン 0.1.0-beta.2 を入れて開き直しています… | - | ",
    "error | 新しいバージョン 0.1.0-beta.2 を入れられませんでした。ダウンロードのページから入れ直してください | - | releases,skip",
  ]);
});

test("noticeOf: 開き直すのを待っているものを並べ、ないものは出さない", () => {
  const text = (running: number, recording: boolean) => noticeOf({ kind: "waiting", version: "0.1.0-beta.2", running, recording }, "0.1.0-beta.1")?.text;
  assert.equal(text(2, true), "作業が終わったら開き直します（作業中のチャット 2 件・会議の録音中）");
  assert.equal(text(0, true), "作業が終わったら開き直します（会議の録音中）");
  assert.equal(text(1, false), "作業が終わったら開き直します（作業中のチャット 1 件）");
});

test("showsBadge: 入れるか飛ばすまで印を残し、ダウンロード中・確かめた結果だけでは付けない", () => {
  assert.deepEqual(states.filter(showsBadge).map((s) => s.kind), ["ready", "waiting", "confirming", "held", "installing", "failed"]);
});
