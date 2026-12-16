// Antigravity SQLite step_payload の protobuf 読み取り・デコーダ・53bit varint 境界と異常入力安全化の単体テスト
import assert from "node:assert/strict";
import { test } from "vitest";
import { decodeText, decodeUtf8, protoBytesFields, protoFields, readNestedText } from "./proto";

const utf8 = (s: string) => new TextEncoder().encode(s);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

const tag = (field: number, wire: number) => new Uint8Array([(field << 3) | wire]);

test("protoFields: 53bit 最大値・54bit 超・10 バイト負数 varint・wire 1/5 と異常入力を安全に処理する", () => {
  // Number.MAX_SAFE_INTEGER (2^53 - 1) は 8 バイト varint として正確に読む
  const maxSafeVarint = new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x0f]);
  // 2^53 は安全整数を超えるため varint: null としつつ skipVarint で後続フィールドを壊さない
  const unsafeVarint = new Uint8Array([0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x10]);
  // 10 バイトの負数 varint
  const neg10Bytes = new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]);

  const msg = concat(
    tag(1, 0),
    maxSafeVarint,
    tag(2, 0),
    unsafeVarint,
    tag(3, 0),
    neg10Bytes,
    tag(4, 1),
    new Uint8Array(8),
    tag(5, 5),
    new Uint8Array(4),
    tag(6, 2),
    new Uint8Array([2]),
    utf8("ok"),
  );
  assert.deepEqual(protoFields(msg), [
    { field: 1, wire: 0, varint: Number.MAX_SAFE_INTEGER },
    { field: 2, wire: 0, varint: null },
    { field: 3, wire: 0, varint: null },
    { field: 6, wire: 2, bytes: utf8("ok") },
  ]);
  assert.deepEqual(protoBytesFields(msg), [{ field: 6, bytes: utf8("ok") }]);

  // 異常入力はすべて例外を投げず null を返す
  assert.equal(protoFields(new Uint8Array([0x00])), null, "field <= 0");
  assert.equal(protoFields(concat(tag(1, 0), new Uint8Array(11).fill(0x80))), null, "11 バイト超 varint");
  assert.equal(protoFields(concat(tag(1, 1), new Uint8Array(7))), null, "wire=1 切り詰め");
  assert.equal(protoFields(concat(tag(1, 5), new Uint8Array(3))), null, "wire=5 切り詰め");
  assert.equal(protoFields(concat(tag(1, 2), new Uint8Array([5]), utf8("abc"))), null, "wire=2 切り詰め");
  assert.equal(protoFields(tag(1, 3)), null, "未知 wire type 3");
  assert.equal(protoFields(tag(1, 4)), null, "未知 wire type 4");
  assert.equal(protoBytesFields(tag(1, 3)), null);
});

test("decodeText・decodeUtf8・readNestedText: ANSI エスケープ許容と不正バイト・制御文字・経路欠損を切り分ける", () => {
  const ansi = utf8("色付き\x1b[31mRED\x1b[0m\t行\n");
  assert.equal(decodeText(ansi), null, "未知フィールド探索用の decodeText は制御文字を弾く");
  assert.equal(decodeUtf8(ansi), "色付き\x1b[31mRED\x1b[0m\t行\n", "既知文字列用の decodeUtf8 は ANSI エスケープを保つ");

  const invalidUtf8 = new Uint8Array([0xff, 0xfe]);
  assert.equal(decodeText(invalidUtf8), null);
  assert.equal(decodeUtf8(invalidUtf8), null);

  const nested = concat(tag(2, 2), new Uint8Array([ansi.length + 2]), tag(10, 2), new Uint8Array([ansi.length]), ansi);
  assert.equal(readNestedText(nested, [2, 10]), null);
  assert.equal(readNestedText(nested, [2, 10], decodeUtf8), "色付き\x1b[31mRED\x1b[0m\t行\n");
  assert.equal(readNestedText(nested, [2, 99], decodeUtf8), null);
});
