// 会議の録音を始めさせない理由と、終える前の待ち（⌘Q のあと、頼まれた仕事が済むのを待つ間）に録音を止めておくこと（Electron に依らない。index.ts が使う）

/** 終える前の待ちの間（ウィンドウは隠れている）に、始めさせない理由 */
export const QUITTING_TEXT = "Kickoff を終了するところなので、会議の録音を始められません";

/** updates = アプリの中の更新を入れ始めた / restore = 控えに戻している / quit = 終えるのを待っている */
type BlockOwner = "updates" | "restore" | "quit";

interface StartGateDeps {
  /** 録っている最中か（まとめているところは含めない） */
  recording(): boolean;
  /** 録音を止め、最後の区切りを書き終えるまで待つ */
  stop(): Promise<void>;
  notify(title: string, body: string): void;
}

export function createStartGate({ recording, stop, notify }: StartGateDeps) {
  /** 持ち主ごとに分け、片方が外してももう片方は残す */
  const blocks = new Map<BlockOwner, string>();
  /** 起こし終えたのを待つ（起こしていなければ済んでいる） */
  let spawned: Promise<unknown> = Promise.resolve();

  return {
    set(owner: BlockOwner, reason: string | null): void {
      if (reason === null) blocks.delete(owner);
      else blocks.set(owner, reason);
    },
    /** 始めさせない理由（なければ null） */
    reason: (): string | null => blocks.values().next().value ?? null,
    /** 終えるのを待つ間は、メニューバーとキーの頼みをコアに送る前に断って知らせる（ウィンドウが隠れていて、ほかに伝える所がない） */
    refused(): boolean {
      const reason = blocks.get("quit");
      if (reason !== undefined) notify("会議の録音", reason);
      return reason !== undefined;
    },
    /** 録音のコマンドを起こし始めた */
    spawning<T>(starting: Promise<T>): Promise<T> {
      spawned = starting.catch(() => {});
      return starting;
    },
    /** 終えるつもりの利用者に聞こえないところで、録り続けない・録り始めない（起こしている途中のものは、起き終えたら止める） */
    async beforeHold(): Promise<void> {
      blocks.set("quit", QUITTING_TEXT);
      if (recording()) await stop();
      await spawned;
      // 起き終えるまでに開き直していたら、そのまま録らせる
      if (blocks.has("quit") && recording()) await stop();
    },
    /** 開き直した（止めた録音は止めたまま） */
    onReopen: (): void => void blocks.delete("quit"),
  };
}
