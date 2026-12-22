import { onTestFinished } from "vitest";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";

/**
 * 確認ダイアログの依頼を横取りして答えるテスト補助（出た依頼を配列で返し、テスト終了時に setAskHost(undefined) で後片付けする）。
 * reply は null ならキャンセル、真偽値ならそのチェック状態で実行、{ ok, checked } なら実行/キャンセルとチェック状態を個別に指定する
 */
export function answerConfirm(reply: boolean | null | { ok: boolean; checked: boolean }): AskRequest[] {
  const { ok, checked } = typeof reply === "object" && reply !== null ? reply : { ok: reply !== null, checked: reply === true };
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    if (req.kind === "confirm") req.resolve(ok, (req.checks ?? []).map(() => checked), "");
  });
  onTestFinished(() => setAskHost(undefined));
  return asked;
}

/** 選ぶダイアログ（保存 / 保存しない など）の依頼に、answers を順に答える（null・足りなければキャンセル）。出た依頼を配列で返す */
export function answerChoices(...answers: (string | null)[]): AskRequest[] {
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    if (req.kind === "choice") req.resolve(answers.shift() ?? null, false, []);
  });
  onTestFinished(() => setAskHost(undefined));
  return asked;
}
