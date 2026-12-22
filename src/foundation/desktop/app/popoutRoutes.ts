/** 別ウィンドウの行き先が、その頭のどれかに当てはまるか（後ろに続いてよいのは次の項目だけ。タスク 1 の頭で、タスク 12 のウィンドウを選ばない） */
export const isRouteUnder = (route: string, heads: readonly string[]): boolean => heads.some((head) => route === head || route.startsWith(`${head}&`));
