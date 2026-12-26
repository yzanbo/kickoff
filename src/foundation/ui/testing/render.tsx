// 部品を本物の React で描いて effect まで動かすテストの補助（組 ui = *.test.tsx だけで使う。外すのは vitest.setup.ui.ts）。
// 部品に渡す値は props で渡す。部品がテストの変数を直に読むと、React Compiler が「変わらない値」とみなし、描き直しても古い値のままになる
import { act, Activity, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { vi } from "vitest";

const mounted: (() => Promise<void>)[] = [];

// 描いたものをすべて外す（差し替えたグローバルを戻す前に。片付けが差し替えた物を呼ぶため）
export async function unmountAll(): Promise<void> {
  for (const unmount of mounted.splice(0).reverse()) await unmount();
}

// 描く（toBack・toFront は、チャットのタブを裏に回す・表に戻すのと同じ Activity）
export async function mount(node: () => ReactNode, { strict = false } = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let front = true;
  const tree = () => <Activity mode={front ? "visible" : "hidden"}>{node()}</Activity>;
  const draw = () => act(async () => root.render(strict ? <StrictMode>{tree()}</StrictMode> : tree()));
  mounted.push(() => act(async () => root.unmount()));
  await draw();
  return { host, draw, toBack: () => ((front = false), draw()), toFront: () => ((front = true), draw()) };
}

// 操作して、state の変わったあとまで待つ
export const run = (fn: () => unknown) => act(async () => void (await fn()));
