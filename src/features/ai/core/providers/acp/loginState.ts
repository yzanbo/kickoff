import { errorMessage } from "@shared/foundation/errors";
import type { AcpLoginProbe } from "./auth";

/** ログインしていない・確かめられなかった答えを使い回す長さ（状態は画面を開くたびに読まれるので、続けて起動しない。ログインし直したら再確認で分かる長さ） */
const RECHECK_MS = 15_000;

/** いま分かっているログインの様子（error は確かめられなかった理由） */
export type AcpLoginKnown = AcpLoginProbe | { error: string };

/**
 * サブスクのログインの様子の覚え（メモリだけ）。ログインしていると分かったら、実行が断られる・ログインし直すまで聞き直さない
 * （聞くと空の会話の記録がエージェントの置き場に残るため）。ログインしていない・確かめられなかったときは、少し間をあけて聞き直す。
 * 実行・ログインで分かった様子は note で直す（聞いている間に直したら、その答えで上書きしない）
 */
export class AcpLoginState {
  private known: { value: AcpLoginKnown; at: number } | null = null;
  private inflight: Promise<AcpLoginKnown> | null = null;
  /** note のたびに増やす（聞いている間に直した様子を、古い答えで上書きしない） */
  private generation = 0;

  constructor(
    private readonly probe: () => Promise<AcpLoginProbe>,
    private readonly now: () => number = Date.now,
  ) {}

  /** 実行・ログインで分かった様子を覚える（loggedIn: null は忘れて次に聞き直す。plan が null なら前に分かったプランを残す） */
  note(loggedIn: boolean | null, plan: string | null = null): void {
    this.generation++;
    if (loggedIn === null) this.known = null;
    else if (!loggedIn) this.known = { value: { loggedIn: false }, at: this.now() };
    else {
      const before = this.known?.value;
      const kept = before && "loggedIn" in before && before.loggedIn ? before.plan : null;
      this.known = { value: { loggedIn: true, plan: plan ?? kept }, at: this.now() };
    }
  }

  async current(): Promise<AcpLoginKnown> {
    const known = this.known;
    if (known && (isLoggedIn(known.value) || this.now() - known.at < RECHECK_MS)) return known.value;
    if (this.inflight) return this.inflight;
    const started = this.generation;
    const job = this.probe()
      .then(
        (value): AcpLoginKnown => value,
        (e: unknown): AcpLoginKnown => ({ error: errorMessage(e) }),
      )
      .then((value) => {
        if (this.generation === started) this.known = { value, at: this.now() };
        return this.known?.value ?? value;
      })
      .finally(() => (this.inflight = null));
    this.inflight = job;
    return job;
  }
}

const isLoggedIn = (value: AcpLoginKnown): boolean => "loggedIn" in value && value.loggedIn;
