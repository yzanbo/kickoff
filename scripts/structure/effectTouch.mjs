// 構造の検査の effect のうち、effect が React の外の物に触っているかの読み方（使うのは effects.mjs）
/** 触ったら React の外の物とみなすグローバル */
const OUTSIDE = new Set([
  ..."window document navigator localStorage sessionStorage performance URL location history Notification CSS globalThis".split(" "),
  ..."queueMicrotask setTimeout setInterval clearTimeout clearInterval requestAnimationFrame cancelAnimationFrame getComputedStyle fetch".split(" "),
  ..."AppState Linking Keyboard Alert".split(" "),
]);
/** 計算だけのグローバルと、画面に出ない記録（触っても外の物とはみなさない） */
const PURE = new Set("console Math JSON Object Array Number String Boolean Set Map Date Symbol parseInt parseFloat isNaN Promise RegExp BigInt".split(" "));
/** 返す set〇〇 が、自分の state でなく保存を書き換える hook */
const SAVING_HOOKS = new Set(["useSetting", "useStoredState"]);
// 要素の大きさ・位置を読む名前（描いた結果は描くまで分からないので、外の物とみなす）
const MEASURES = /^(getBoundingClientRect|getClientRects|(client|offset|scroll)(Width|Height|Top|Left))$/;
/** useRef の型や初めの値がこれなら、画面の要素など React の外の物を持つ ref とみなす */
const OUTSIDE_REF = /HTML|SVG|Element|Handle|Editor|View|Observer|Terminal|Socket|Session|Recording|AbortController|Timer|Animation|=>/;
/** hook が返した物のうち、自分の state を変える関数（popover.setOpen・menu.close など） */
const HOOK_SETTER = /^\w+\.(set[A-Z]\w*|set|clear|close|reset|reload)$/;

// 渡した関数をその場で呼ぶだけのもの（中へ進む）
const CALLS_NOW = /^(startTransition|.+\.forEach)$/;

const isFunction = (n) => ["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"].includes(n?.type);

// 何もしない関数か（空の中身・undefined を返すだけ）
const isEmptyFunction = (n) => (n.body.type === "BlockStatement" ? n.body.body.length === 0 : n.body.type === "Identifier" && n.body.name === "undefined");

/** 木を上からたどる（visit が false を返したら、その下は見ない） */
function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return node.forEach((x) => walk(x, visit));
  if (typeof node.type === "string" && visit(node) === false) return;
  for (const key of Object.keys(node)) if (key !== "parent" && node[key] && typeof node[key] === "object") walk(node[key], visit);
}

/** 名前（a・a.b.c）。名前でなければ null */
export function nameOf(n) {
  if (n?.type === "Identifier") return n.name;
  if (n?.type === "MemberExpression") return `${nameOf(n.object) ?? "?"}.${n.property?.name ?? "?"}`;
  if (n?.type === "ChainExpression" || n?.type === "ParenthesizedExpression") return nameOf(n.expression);
  return null;
}

/** このファイルの中の、名前と役目の対応 */
export function collectNames(program, text) {
  const names = { setters: new Set(), hookObjects: new Set(), functions: new Map(), scopes: [], params: new Set(), valueRefs: new Set() };
  const addFunction = (name, fn, at) => names.functions.set(name, [...(names.functions.get(name) ?? []), { fn, at }]);
  walk(program, (n) => {
    if (n.type === "VariableDeclarator" && n.init) {
      const callee = n.init.type === "CallExpression" ? nameOf(n.init.callee) : null;
      if (callee && /^use[A-Z]/.test(callee) && callee !== "useEffectEvent" && callee !== "useRef") {
        if (n.id.type === "ArrayPattern" && !SAVING_HOOKS.has(callee)) for (const e of n.id.elements) if (e?.name && /^set[A-Z]/.test(e.name)) names.setters.add(e.name);
        if (n.id.type === "ArrayPattern" && (callee === "useReducer" || callee === "useState") && n.id.elements[1]?.name) names.setters.add(n.id.elements[1].name);
        if (n.id.type === "ObjectPattern") for (const p of n.id.properties) if (p.value?.name && /^set[A-Z]/.test(p.value.name)) names.setters.add(p.value.name);
        if (n.id.type === "Identifier") names.hookObjects.add(n.id.name);
      }
      if (n.id.type === "ObjectPattern" && n.init.type === "Identifier" && names.hookObjects.has(n.init.name)) {
        for (const p of n.id.properties) if (p.value?.name && /^set[A-Z]/.test(p.value.name)) names.setters.add(p.value.name);
      }
      if (callee === "useRef" && n.id.name) {
        const type = n.init.typeArguments ? text.slice(n.init.typeArguments.start, n.init.typeArguments.end) : "";
        const first = n.init.arguments[0];
        const holdsOutside = OUTSIDE_REF.test(type) || (!type && (!first || (first.type === "Literal" && first.value === null)));
        if (!holdsOutside) names.valueRefs.add(n.id.name);
      }
      if ((callee === "useEffectEvent" || callee === "useCallback") && n.id.name) addFunction(n.id.name, n.init.arguments[0], n.start);
      if (isFunction(n.init) && n.id.name) addFunction(n.id.name, n.init, n.start);
    }
    if (n.type === "FunctionDeclaration" && n.id) addFunction(n.id.name, n, n.start - 1);
    if (!isFunction(n)) return;
    names.scopes.push(n);
    for (const p of n.params ?? []) walk(p, (m) => void (m.type === "Identifier" && names.params.add(m.name)));
  });
  return names;
}

// 位置 at から見える、名前 nm の手元の関数（同じ名前がほかの部品にもあるので、いちばん内側のものを選ぶ）
function visibleFunction(names, nm, at) {
  let found = null;
  for (const f of names.functions.get(nm) ?? []) {
    const around = names.scopes.filter((s) => s.start <= f.at && f.at < s.end);
    if (around.every((s) => s.start <= at && at < s.end) && (!found || around.length > found.depth)) found = { fn: f.fn, depth: around.length };
  }
  if (!found) return undefined;
  // 引数が同じ名前を隠していれば、手元の関数ではない（渡された物を呼んでいる）
  const inside = names.scopes.filter((s) => s.start <= at && at < s.end);
  return inside.some((s, i) => i >= found.depth && paramNames(s).has(nm)) ? undefined : found.fn;
}

const paramNames = (fn) => {
  const names = new Set();
  walk(fn.params ?? [], (m) => void (m.type === "Identifier" && names.add(m.name)));
  return names;
};

/** effect 1 つが、何を変えて（state・親・ref）、外の何に触っているか */
export function inspect(effect, names) {
  const found = { state: new Set(), parent: new Set(), ref: new Set(), outside: new Set() };
  const isSetter = (nm) => names.setters.has(nm) || (HOOK_SETTER.test(nm) && names.hookObjects.has(nm.split(".")[0]));
  // 親から渡された on〇〇・set〇〇（引数で受けた物の set〇〇 は、editor.setValue のような外の物の操作なので入れない）
  const isParentCall = (nm) => (/(^|\.)on[A-Z]\w*$/.test(nm) && names.params.has(nm.split(".")[0])) || /^(props|p)\.(on|set)[A-Z]\w*$/.test(nm) || (/^set[A-Z]\w*$/.test(nm) && names.params.has(nm));
  // 名前は、呼んだ所（at）から見えるもので引く（effect から呼んだ関数の中の関数は、effect の場所からは見えない）
  const localFunction = (nm, at) => visibleFunction(names, nm, at);

  /** 名前を呼んだ: 自分の state・親への知らせ・手元の関数（中へ進む）・計算・それ以外 */
  const called = (nm, at, statement, depth, seen) => {
    if (isSetter(nm)) found.state.add(nm);
    else if (isParentCall(nm)) found.parent.add(nm);
    else if (localFunction(nm, at)) {
      const fn = localFunction(nm, at);
      if (!seen.has(fn) && depth < 5) scan(fn, depth + 1, new Set([...seen, fn]), statement);
    } else if (PURE.has(nm.split(".")[0])) return;
    // 値を受け取らない呼び出し（文として呼ぶもの）は、外の物を動かしているとみなす
    else if (statement) found.outside.add(nm);
  };

  // dropped = 返す値を使わずに呼んでいる（return f() も、f を文として呼ぶのと同じ）
  function scan(fn, depth, seen, dropped = true) {
    if (!fn) return;
    if (!isFunction(fn)) return void (nameOf(fn) ? called(nameOf(fn), fn.start, true, depth, seen) : found.outside.add("?"));
    const block = fn.body.type === "BlockStatement";
    // 片付けを返すなら、購読・タイマーなど外の物を使っている（自分の state を変える・親に知らせるだけの片付けは、その分として数える）
    const returned = [];
    if (block) walk(fn.body, (m) => (isFunction(m) ? false : void (m.type === "ReturnStatement" && m.argument && returned.push(m.argument))));
    else returned.push(fn.body);
    if (depth === 0) {
      for (const r of returned) {
        const nm = r.type === "CallExpression" ? nameOf(r.callee) : null;
        const cleanup = isFunction(r) ? r : r.type === "Identifier" ? localFunction(r.name, r.start) : null;
        if (isFunction(cleanup) ? !isEmptyFunction(cleanup) : block && r.type === "Identifier" && r.name !== "undefined") {
          const inner = isFunction(cleanup) ? inspect(cleanup, names) : null;
          if (inner && inner.outside.size + inner.ref.size === 0 && inner.state.size + inner.parent.size > 0) {
            for (const s of inner.state) found.state.add(s);
            for (const s of inner.parent) found.parent.add(s);
          } else found.outside.add("片付け");
        }
        // 引数で受けた物の onX を呼んで返す（session.onEvent(…)）のは、親への知らせでなく購読
        else if (nm && /\.on[A-Z]\w*$/.test(nm) && !/^(props|p)\./.test(nm)) found.outside.add(nm);
        else if (nm && !isSetter(nm) && !isParentCall(nm) && !localFunction(nm, r.start) && !CALLS_NOW.test(nm)) found.outside.add(nm);
      }
    }
    const statements = new Set();
    if (!block) collectStatements(fn.body, statements);
    else if (dropped && depth > 0) for (const r of returned) collectStatements(r, statements);
    walk(fn.body, (m) => {
      if (isFunction(m)) return false;
      if (m.type === "ExpressionStatement") collectStatements(m.expression, statements);
      if (m.type === "AwaitExpression" || (m.type === "ForOfStatement" && m.await)) found.outside.add("await");
      if (m.type === "NewExpression" && !PURE.has(nameOf(m.callee))) found.outside.add(`new ${nameOf(m.callee)}`);
      if (m.type === "AssignmentExpression" && /\.current$/.test(nameOf(m.left) ?? "")) {
        found.ref.add(nameOf(m.left));
        walk(m.right, (x) => (isFunction(x) ? false : void look(x, statements, depth, seen)));
        return false;
      }
      // 物の属性への代入（el.title = …）
      if (m.type === "AssignmentExpression" && m.left.type === "MemberExpression") found.outside.add(nameOf(m.left) ?? "?");
      look(m, statements, depth, seen);
    });
  }

  function look(m, statements, depth, seen) {
    if (m.type === "MemberExpression" && !m.computed && m.property?.name === "current" && !names.valueRefs.has(nameOf(m.object))) found.outside.add(nameOf(m));
    if (m.type === "MemberExpression" && !m.computed && MEASURES.test(m.property?.name ?? "")) found.outside.add(m.property.name);
    if (m.type === "Identifier" && OUTSIDE.has(m.name)) found.outside.add(m.name);
    if (m.type !== "CallExpression") return;
    const callee = m.callee.type === "ParenthesizedExpression" ? m.callee.expression : m.callee;
    if (CALLS_NOW.test(nameOf(callee) ?? "") && m.arguments[0]) scan(m.arguments[0], depth + 1, seen);
    else if (nameOf(callee)) called(nameOf(callee), m.start, statements.has(m), depth, seen);
    // その場で呼ぶ関数（(async () => { … })()）は、中へ進む
    else if (isFunction(callee)) scan(callee, depth + 1, seen);
    else if (statements.has(m)) found.outside.add("?");
  }

  scan(effect, 0, new Set());
  return found;
}

/** 値を受け取らずに呼んでいるもの（a && f()・a ? f() : g()・void f() の中も） */
function collectStatements(e, into) {
  if (!e) return;
  if (e.type === "LogicalExpression") collectStatements(e.right, into);
  else if (e.type === "ConditionalExpression") (collectStatements(e.consequent, into), collectStatements(e.alternate, into));
  else if (e.type === "UnaryExpression" && e.operator === "void") collectStatements(e.argument, into);
  else if (e.type === "SequenceExpression") e.expressions.forEach((x) => collectStatements(x, into));
  else if (e.type === "ParenthesizedExpression" || e.type === "ChainExpression") collectStatements(e.expression, into);
  else if (e.type === "CallExpression") into.add(e);
}

