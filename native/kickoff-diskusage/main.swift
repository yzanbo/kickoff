// フォルダの使用量と「消すと空く量」を測る小さなコマンド。
// Kickoff のコアが、設定の「ストレージ」で呼ぶ（src/foundation/core/system/diskUsage.ts）。
//
//   kickoff-diskusage
//       標準入力に 1 行ずつ {"id":…,"root":絶対パス,"exclude":[絶対パス,…]} を受け、測り終えるごとに 1 行ずつ
//       {"id":…,"bytes":使用量,"freeable":消すと空く量,"errors":読めなかった数} を書く（空く量を測れないディスクなら freeable を書かない）。入力が閉じたら終わる
//
// APFS は複製（cp -c・git worktree の node_modules の写しなど）の中身を共有するので、使用量を足しただけでは、消しても空かない分まで数える。
// ATTR_CMNEXT_PRIVATESIZE は、そのファイルだけが使っている量を返す。du や Finder には出ない
import Darwin
import Foundation

struct Request: Decodable {
  let id: String
  let root: String
  let exclude: [String]
}

struct Answer: Encodable {
  let id: String
  var bytes: Int64 = 0
  /** そのファイルだけの量を答えないディスク（APFS でない外付けなど）なら nil */
  var freeable: Int64? = 0
  var errors = 0

  /** privateSize が nil のものを足すと、全体も分からなくなる。中身のないもの（空のファイル・小さなリンク）は、答えがなくても 0 と分かる */
  mutating func free(_ privateSize: Int64?, of allocated: Int64) {
    guard let now = freeable, let more = privateSize ?? (allocated == 0 ? 0 : nil) else {
      freeable = nil
      return
    }
    freeable = now + more
  }
}

/** ハードリンクの 1 つの中身（測ったフォルダの中で見つけたリンクの数が全部の数にそろえば、消すと空く） */
struct Linked {
  var seen: UInt32
  let total: UInt32
  let allocated: Int64
  let privateSize: Int64?
}

/** getattrlistbulk が 1 件に書く値の並び（頼んだ属性の順。returned の印がない値は書かれないので、読みながら進める） */
struct Entry {
  var name = ""
  var error: UInt32 = 0
  var type: UInt32 = 0
  var fileId: UInt64 = 0
  var links: UInt32 = 1
  var allocated: Int64 = 0
  /** nil = 答えがない */
  var privateSize: Int64?
}

let BUFFER_BYTES = 256 * 1024

/** 名前・種類・番号・リンクの数・使用量・そのファイルだけの量を頼む */
func attributes() -> attrlist {
  var list = attrlist()
  list.bitmapcount = u_short(ATTR_BIT_MAP_COUNT)
  list.commonattr = attrgroup_t(ATTR_CMN_RETURNED_ATTRS) | attrgroup_t(ATTR_CMN_NAME) | attrgroup_t(ATTR_CMN_ERROR) | attrgroup_t(ATTR_CMN_OBJTYPE) | attrgroup_t(ATTR_CMN_FILEID)
  list.fileattr = attrgroup_t(ATTR_FILE_LINKCOUNT) | attrgroup_t(ATTR_FILE_ALLOCSIZE)
  list.forkattr = attrgroup_t(ATTR_CMNEXT_PRIVATESIZE)
  return list
}

/** 並びの詰まった値を 1 つ読んで進む（境目がそろっていないので loadUnaligned） */
func take<T>(_ p: inout UnsafeRawPointer, _: T.Type) -> T {
  defer { p += MemoryLayout<T>.size }
  return p.loadUnaligned(as: T.self)
}

/** 1 件を読む。値は、共通（返した印 → エラー → 名前 → 種類 → 番号）→ ファイル（リンクの数 → 使用量）→ 拡張（そのファイルだけの量）の順に並ぶ */
func parse(_ start: UnsafeRawPointer) -> (entry: Entry, length: Int) {
  var p = start
  let length = Int(take(&p, UInt32.self))
  let returned = take(&p, attribute_set_t.self)
  var e = Entry()
  if returned.commonattr & attrgroup_t(ATTR_CMN_ERROR) != 0 { e.error = take(&p, UInt32.self) }
  if returned.commonattr & attrgroup_t(ATTR_CMN_NAME) != 0 {
    let at = p
    let ref = take(&p, attrreference_t.self)
    e.name = String(cString: (at + Int(ref.attr_dataoffset)).assumingMemoryBound(to: CChar.self))
  }
  if returned.commonattr & attrgroup_t(ATTR_CMN_OBJTYPE) != 0 { e.type = take(&p, UInt32.self) }
  if returned.commonattr & attrgroup_t(ATTR_CMN_FILEID) != 0 { e.fileId = take(&p, UInt64.self) }
  if returned.fileattr & attrgroup_t(ATTR_FILE_LINKCOUNT) != 0 { e.links = take(&p, UInt32.self) }
  if returned.fileattr & attrgroup_t(ATTR_FILE_ALLOCSIZE) != 0 { e.allocated = take(&p, Int64.self) }
  if returned.forkattr & attrgroup_t(ATTR_CMNEXT_PRIVATESIZE) != 0 { e.privateSize = take(&p, Int64.self) }
  return (e, length)
}

final class Meter {
  private var answer: Answer
  /** 測るフォルダのあるディスク */
  private var device: dev_t = 0
  private let exclude: Set<String>
  private var linked: [UInt64: Linked] = [:]
  private let buffer = UnsafeMutableRawPointer.allocate(byteCount: BUFFER_BYTES, alignment: 16)

  init(_ request: Request) {
    answer = Answer(id: request.id)
    exclude = Set(request.exclude)
  }
  deinit { buffer.deallocate() }

  func measure(_ root: String) -> Answer {
    var st = stat()
    // もうないものは、何も使っていない
    guard lstat(root, &st) == 0 else {
      if errno != ENOENT { answer.errors += 1 }
      return answer
    }
    device = st.st_dev
    if exclude.contains(root) { return answer }
    if st.st_mode & S_IFMT == S_IFDIR { walk(root) } else { single(root, st) }
    for one in linked.values where one.seen >= one.total { answer.free(one.privateSize, of: one.allocated) }
    return answer
  }

  /** フォルダでないものを 1 つ測る */
  private func single(_ path: String, _ st: stat) {
    answer.bytes += Int64(st.st_blocks) * 512
    var list = attributes()
    list.commonattr = attrgroup_t(ATTR_CMN_RETURNED_ATTRS)
    list.fileattr = 0
    guard getattrlist(path, &list, buffer, BUFFER_BYTES, UInt32(FSOPT_ATTR_CMN_EXTENDED) | UInt32(FSOPT_NOFOLLOW)) == 0 else {
      answer.free(nil, of: Int64(st.st_blocks) * 512)
      return
    }
    if st.st_nlink == 1 { answer.free(parse(buffer).entry.privateSize, of: Int64(st.st_blocks) * 512) }
  }

  /** 中を順に測る（深いフォルダでも積み重ならないように、待ちの列で回す）。別のディスクのつなぎ目とリンクの先へは入らない */
  private func walk(_ root: String) {
    var waiting = [root]
    while let dir = waiting.popLast() {
      let fd = open(dir, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
      guard fd >= 0 else {
        // 読む間に消えたものは数えない
        if errno != ENOENT { answer.errors += 1 }
        continue
      }
      defer { close(fd) }
      var st = stat()
      guard fstat(fd, &st) == 0, st.st_dev == device else { continue }
      var list = attributes()
      while true {
        let count = getattrlistbulk(fd, &list, buffer, BUFFER_BYTES, UInt64(FSOPT_ATTR_CMN_EXTENDED))
        if count < 0 { answer.errors += 1 }
        if count <= 0 { break }
        var p = UnsafeRawPointer(buffer)
        for _ in 0..<count {
          let (entry, length) = parse(p)
          p += length
          add(entry, in: dir, to: &waiting)
        }
      }
    }
  }

  private func add(_ entry: Entry, in dir: String, to waiting: inout [String]) {
    if entry.error != 0 {
      answer.errors += 1
      return
    }
    if entry.type == VDIR.rawValue {
      let path = dir == "/" ? "/" + entry.name : dir + "/" + entry.name
      if !exclude.contains(path) { waiting.append(path) }
      return
    }
    // ファイルを 1 つだけ除くこともある（使用中の DB など）。除くものがなければ、パスを作る手間を省く
    if !exclude.isEmpty && exclude.contains(dir + "/" + entry.name) { return }
    if entry.links < 2 {
      answer.bytes += entry.allocated
      answer.free(entry.privateSize, of: entry.allocated)
      return
    }
    if var one = linked[entry.fileId] {
      one.seen += 1
      linked[entry.fileId] = one
      return
    }
    linked[entry.fileId] = Linked(seen: 1, total: entry.links, allocated: entry.allocated, privateSize: entry.privateSize)
    answer.bytes += entry.allocated
  }
}

let decoder = JSONDecoder()
let encoder = JSONEncoder()
encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
while let line = readLine() {
  guard let request = try? decoder.decode(Request.self, from: Data(line.utf8)) else {
    FileHandle.standardError.write(Data("頼みを読めません\n".utf8))
    exit(2)
  }
  let answer = autoreleasepool { Meter(request).measure(request.root) }
  FileHandle.standardOutput.write(try! encoder.encode(answer) + Data("\n".utf8))
}
