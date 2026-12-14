// 登録された関数に順に聞き、最初の答えを返す（純粋）。断る理由・当て直した中身など、登録先が「自分の分でなければ null」と答える形に使う

/** items を順に answer に渡し、最初に null でない答えを返す（答えが出たら後ろは呼ばない。どれも null なら null） */
export function firstAnswer<I, T>(items: readonly I[], answer: (item: I) => T | null): T | null {
  for (const item of items) {
    const found = answer(item);
    if (found !== null) return found;
  }
  return null;
}
