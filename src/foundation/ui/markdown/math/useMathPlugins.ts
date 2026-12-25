import "./katex.vendor.css";
import { useEffect } from "react";
import { loadOnce } from "@/foundation/ui/lib/loadOnce";
import { createCell, useCell } from "@/foundation/ui/store";
import type { MathPlugins } from "@/foundation/ui/markdown/markdownProcessor";
import { mathPluginsOf } from "./mathPlugins";

// KaTeX は大きいので、数式が出てきたときに初めて読み込む（読み込んだら、すべての Markdown で使う）。CSS だけは上で先に読む
// （一緒に遅らせると、CSS を 1 度読めなかったあとのやり直しで、Vite の先読みが「読んだ」とみなし、形の崩れた数式が出る）
const plugins = createCell<MathPlugins | null>(null);
const loadMath = loadOnce(() =>
  Promise.all([import("remark-math"), import("rehype-katex")]).then(([remarkMath, rehypeKatex]) => {
    plugins.set(mathPluginsOf(remarkMath.default, rehypeKatex.default));
  }),
);

/** 数式の部品。needed（数式の書き方を含みうる）なら読み込みを頼み、読み込むまでは null（そのあいだ数式は元の文のまま出る） */
export function useMathPlugins(needed: boolean): MathPlugins | null {
  const loaded = useCell(plugins);
  useEffect(() => {
    if (needed && !loaded) void loadMath().catch(() => {});
  }, [needed, loaded]);
  return loaded;
}
