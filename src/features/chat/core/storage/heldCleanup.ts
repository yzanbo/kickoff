/**
 * まとめて消す間、1 件ごとの重い片付けをためる。ためていなければ run はすぐ流す。
 * hold が返す関数は、頼まれていなくても 1 回流す（前の起動でためたまま終わった分を、次の起動で流すため）
 */
export function heldCleanup(clean: () => Promise<void>): { run(): Promise<void>; hold(): () => Promise<void> } {
  let holding = 0;
  return {
    run: async () => {
      if (holding === 0) await clean();
    },
    hold: () => {
      holding++;
      return () => {
        holding--;
        return clean();
      };
    },
  };
}
