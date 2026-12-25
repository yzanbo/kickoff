// 構造の検査の effect のうち、effect が React の外の物に触っているかの読み方（使うのは effects.mjs）
/** 触ったら React の外の物とみなすグローバル */
const OUTSIDE = new Set([
  ..."window document navigator localStorage sessionStorage performance URL location history Notification CSS globalThis".split(" "),
  ..."queueMicrotask setTimeout setInterval clearTimeout clearInterval requestAnimationFrame cancelAnimationFrame getComputedStyle fetch".split(" "),
  ..."AppState Linking Keyboard Alert".split(" "),
]);
/** 計算だけのグローバル（触っても外の物とはみなさない） */
const PURE = new Set("Math JSON Object Array Number String Boolean Set Map Date Symbol parseInt parseFloat isNaN Promise RegExp BigInt".split(" "));
/** 返す set〇〇 が、自分の state でなく保存を書き換える hook */
const SAVING_HOOKS = new Set(["useSetting", "useStoredState"]);
// 要素の大きさ・位置を読む名前（描いた結果は描くまで分からないので、外の物とみなす）
const MEASURES = /^(getBoundingClientRect|getClientRects|(client|offset|scroll)(Width|Height|Top|Left))$/;
/** useRef の型や初めの値がこれなら、画面の要素など React の外の物を持つ ref とみなす */
const OUTSIDE_REF = /HTML|SVG|Element|Handle|Editor|View|Observer|Terminal|Socket|Session|Recording|AbortController|Timer|Animation|=>/;
/** hook が返した物のうち、自分の state を変える関数（popover.setOpen・menu.close など） */
const HOOK_SETTER = /^\w+\.(set[A-Z]\w*|set|clear|close|reset|reload)$/;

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
  const names = { setters: new Set(), hookObjects: new Set(), functions: new Map(), params: new Set(), valueRefs: new Set() };
  walk(program, (n) => {
    if (n.type === "VariableDeclarator" && n.init) {
      const callee = n.init.type === "CallExpression" ? nameOf(n.init.callee) : null;
      if (callee && /^use[A-Z]/.test(callee) && callee !== "useEffectEvent" && callee !== "useRef") {
        if (n.id.type === "ArrayPattern" && !SAVING_HOOKS.has(callee)) for (const e of n.id.elements) if (e?.name && /^set[A-Z]/.test(e.name)) names.setters.add(e.name);
        if (n.id.type === "ArrayPattern" && callee === "useReducer" && n.id.elements[1]?.name) names.setters.add(n.id.elements[1].name);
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
      if ((callee === "useEffectEvent" || callee === "useCallback") && n.id.name) names.functions.set(n.id.name, n.init.arguments[0]);
      if (isFunction(n.init) && n.id.name) names.functions.set(n.id.name, n.init);
    }
    if (n.type === "FunctionDeclaration" && n.id) names.functions.set(n.id.name, n);
    if (isFunction(n)) for (const p of n.params ?? []) walk(p, (m) => void (m.type === "Identifier" && names.params.add(m.name)));
  });
  return names;
}

/** effect 1 つが、何を変えて（state・親・ref）、外の何に触っているか */
export function inspect(effect, names) {
  const found = { state: new Set(), parent: new Set(), ref: new Set(), outside: new Set() };
  const isSetter = (nm) => names.setters.has(nm) || (HOOK_SETTER.test(nm) && names.hookObjects.has(nm.split(".")[0]));
  const isParentCall = (nm) => /(^|\.)on[A-Z]\w*$/.test(nm) && (names.params.has(nm.split(".")[0]) || /^(props|p)\./.test(nm));

  /** 名前を呼んだ: 自分の state・親への知らせ・手元の関数（中へ進む）・計算・それ以外 */
  const called = (nm, statement, depth, seen) => {
    if (isSetter(nm)) found.state.add(nm);
    else if (isParentCall(nm)) found.parent.add(nm);
    else if (names.functions.has(nm)) {
      if (!seen.has(nm) && depth < 5) scan(names.functions.get(nm), depth + 1, new Set([...seen, nm]));
    } else if (PURE.has(nm.split(".")[0])) return;
    // 値を受け取らない呼び出し（文として呼ぶもの）は、外の物を動かしているとみなす
    else if (statement) found.outside.add(nm);
  };

  function scan(fn, depth, seen) {
    if (!fn) return;
    if (!isFunction(fn)) return void (nameOf(fn) ? called(nameOf(fn), true, depth, seen) : found.outside.add("?"));
    if (fn.async) found.outside.add("async");
    const block = fn.body.type === "BlockStatement";
    // 片付けを返すなら、購読・タイマーなど外の物を使っている
    const returned = [];
    if (block) walk(fn.body, (m) => (isFunction(m) ? false : void (m.type === "ReturnStatement" && m.argument && returned.push(m.argument))));
    else returned.push(fn.body);
    if (depth === 0) {
      for (const r of returned) {
        const nm = r.type === "CallExpression" ? nameOf(r.callee) : null;
        if (isFunction(r) ? !isEmptyFunction(r) : block && r.type === "Identifier" && r.name !== "undefined") found.outside.add("片付け");
        // 引数で受けた物の onX を呼んで返す（session.onEvent(…)）のは、親への知らせでなく購読
        else if (nm && /\.on[A-Z]\w*$/.test(nm) && !/^(props|p)\./.test(nm)) found.outside.add(nm);
        else if (nm && !isSetter(nm) && !isParentCall(nm) && !names.functions.has(nm)) found.outside.add(nm);
      }
    }
    const statements = new Set();
    if (!block) collectStatements(fn.body, statements);
    walk(fn.body, (m) => {
      if (isFunction(m)) return false;
      if (m.type === "ExpressionStatement") collectStatements(m.expression, statements);
      if (m.type === "AwaitExpression") found.outside.add("await");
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
    if (nameOf(callee)) called(nameOf(callee), statements.has(m), depth, seen);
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

