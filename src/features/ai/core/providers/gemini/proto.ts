/**
 * Antigravity CLI（agy）の SQLite steps.step_payload（protobuf）を読み取る最小・読み取り専用ヘルパー
 */

export type ProtoField =
  | { field: number; wire: 0; varint: number | null }
  | { field: number; wire: 2; bytes: Uint8Array };

/** protobuf の varint を 1 つ読む（53bit 超または壊れたバイト列なら null） */
function readVarint(buf: Uint8Array, offset: number): { value: number; next: number } | null {
  let value = 0;
  let shift = 0;
  let i = offset;
  while (i < buf.length && shift < 53) {
    const b = buf[i++];
    const nextValue = value + (b & 0x7f) * 2 ** shift;
    if (!Number.isSafeInteger(nextValue)) return null;
    value = nextValue;
    if ((b & 0x80) === 0) return { value, next: i };
    shift += 7;
  }
  return null;
}

/** protobuf の wire=0 varint を最大 10 バイトまで読み飛ばす（負の int32/int64 や 64bit 値も扱える） */
function skipVarint(buf: Uint8Array, offset: number): number | null {
  let i = offset;
  for (let count = 0; count < 10 && i < buf.length; count++) {
    if ((buf[i++] & 0x80) === 0) return i;
  }
  return null;
}

/** バイト列を UTF-8 の文字列として読む（型が文字列と確定した欄向け。ANSI エスケープ等の制御文字も保持する） */
export function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** バイト列を UTF-8 の表示可能文字列として読む（制御文字を含む未知バイナリなら null） */
export function decodeText(bytes: Uint8Array): string | null {
  const text = decodeUtf8(bytes);
  if (text === null) return null;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return null;
  }
  return text;
}

/** protobuf メッセージのフィールド（wire=0 の varint と wire=2 の length-delimited）を列挙する */
export function protoFields(buf: Uint8Array): ProtoField[] | null {
  const out: ProtoField[] = [];
  let i = 0;
  while (i < buf.length) {
    const tag = readVarint(buf, i);
    if (!tag) return null;
    i = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value & 7;
    if (field <= 0) return null;
    if (wire === 0) {
      const val = readVarint(buf, i);
      if (val) {
        out.push({ field, wire: 0, varint: val.value });
        i = val.next;
      } else {
        // 負数や 64bit の 10 バイト varint でもメッセージ全体のパースを失敗させない
        const next = skipVarint(buf, i);
        if (next === null) return null;
        out.push({ field, wire: 0, varint: null });
        i = next;
      }
    } else if (wire === 1) {
      if (i + 8 > buf.length) return null;
      i += 8;
    } else if (wire === 2) {
      const len = readVarint(buf, i);
      if (!len || len.value < 0 || len.next + len.value > buf.length) return null;
      const start = len.next;
      const end = start + len.value;
      out.push({ field, wire: 2, bytes: buf.subarray(start, end) });
      i = end;
    } else if (wire === 5) {
      if (i + 4 > buf.length) return null;
      i += 4;
    } else {
      return null;
    }
  }
  return out;
}

/** protobuf メッセージの length-delimited フィールドだけを列挙する */
export function protoBytesFields(buf: Uint8Array): { field: number; bytes: Uint8Array }[] | null {
  const fields = protoFields(buf);
  if (!fields) return null;
  return fields.flatMap((f) => (f.wire === 2 ? [{ field: f.field, bytes: f.bytes }] : []));
}

/** 入れ子のフィールド番号パスをたどって UTF-8 テキストを読む（途中に無い・壊れていれば null） */
export function readNestedText(
  buf: Uint8Array,
  fieldPath: readonly number[],
  decode: (bytes: Uint8Array) => string | null = decodeText,
): string | null {
  let cur: Uint8Array | undefined = buf;
  for (const field of fieldPath) {
    if (!cur) return null;
    cur = protoBytesFields(cur)?.find((f) => f.field === field)?.bytes;
  }
  return cur ? decode(cur) : null;
}
