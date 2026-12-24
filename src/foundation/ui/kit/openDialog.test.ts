import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { onTestFinished, test } from "vitest";
import { askDialog, DialogHost, openDialog } from "./openDialog";

/** いま描いているダイアログ（下から重なる順） */
const shown = () => renderToStaticMarkup(createElement(DialogHost));

/** 名前だけのダイアログを開き、閉じる関数を返す（テストの終わりにも閉じる） */
function open(name: string): () => void {
  let close = () => {};
  openDialog((given) => {
    close = given;
    return `[${name}]`;
  });
  shown();
  onTestFinished(close);
  return close;
}

test("openDialog: 開いている間に次を開くと上に重なり、閉じるとその 1 つだけがなくなる（前のものの書きかけを捨てない）", () => {
  const closeFirst = open("接続");
  const closeSecond = open("issue");
  assert.equal(shown(), "[接続][issue]");
  closeSecond();
  assert.equal(shown(), "[接続]");
  // 閉じたものから、もう一度閉じる知らせが来ても、ほかのものは閉じない
  closeSecond();
  assert.equal(shown(), "[接続]");
  closeFirst();
  assert.equal(shown(), "");
});

test("askDialog: 上に次を開いても、下のものの答えは返る。決めたあとの閉じる知らせでは答え直さない", async () => {
  let done: (answer: string | null) => void = () => {};
  const answer = askDialog<string | null>((given) => {
    done = given;
    return "[取消の理由]";
  });
  shown();
  const closeUpper = open("ライセンス");
  done("もう要らない");
  done(null);
  assert.equal(await answer, "もう要らない");
  assert.equal(shown(), "[ライセンス]");
  closeUpper();
});
