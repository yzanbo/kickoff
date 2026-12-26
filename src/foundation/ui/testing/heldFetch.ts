// 答えの返らない読み込みの偽物（画面のテスト ui）。ただ止めたままにすると、ファイルをまたいで残る店が「読み込み中」のまま次のテストへ渡り、
// 読み直しを待つテストが止まる。終わったら vitest.setup.ui.ts が、部品を外したあとに失敗で終わらせる
const held = new Set<(error: Error) => void>();

export const heldResponse = (): Promise<Response> => new Promise((_, reject) => void held.add(reject));

export async function releaseHeldResponses(): Promise<void> {
  // 読み込み中に取り直しを頼まれた店は、終わるともう 1 回読む
  for (let i = 0; held.size > 0 && i < 5; i++) {
    const waiting = [...held];
    held.clear();
    for (const reject of waiting) reject(new Error("テストが終わった"));
    await new Promise((resolve) => setTimeout(resolve));
  }
}
