# effect（`useEffect`・`useLayoutEffect`・`useInsertionEffect`）を使う所

- 使うのは、React の外の物（画面の要素・通信・タイマー・ほかのウィンドウ・外の店・保存・外のライブラリ）に合わせるときだけ。「消したら、外の何がずれるか」に答えられなければ使わない。
- 計算できる値は描くときに出す。ほかの値が変わったら戻す state は、描いている間に、`useState` で覚えた前の値と比べて戻す。操作のあとの処理は操作の関数で、外の値を読んで描くなら `useSyncExternalStore`。
- 親の state を変えるための知らせはせず、その値を親が持つ。自分の ref だけなら `useLatest`・`useEffectEvent`、自分の読み込みのやり直しは `useQuery` の `deps`・`enabled`。
- 新しいファイルで使うなら、何と合わせるかを `scripts/structure/effect-allow.json` に書く。自分の state・ref と親の関数にしか触らないものを残すなら、すぐ上に `// 残す: 理由`。
