// Kickoff（メインとコア）とつなぐ UNIX ソケット。1 行 1 JSON。つないだら初めに hello と合言葉を送らせ、合わなければ切る。
// 同じ利用者のプロセスだけを受ける（getpeereid）。どの相手も 10 秒ごとに何かを送る約束で、黙ったまま続けば切る（固まった相手を、つながっていると見なさないため）
import Darwin
import Foundation

final class SocketClient {
  let fd: Int32
  fileprivate var source: DispatchSourceRead?
  fileprivate var buffer = Data()
  /// 合言葉が合ったか
  fileprivate(set) var authenticated = false
  /// main・core（ログと状態に出すだけ）
  fileprivate(set) var role = "?"
  fileprivate(set) var lastHeard: TimeInterval
  fileprivate let connectedAt: TimeInterval

  fileprivate init(fd: Int32, now: TimeInterval) {
    self.fd = fd
    lastHeard = now
    connectedAt = now
  }
}

final class SocketServer {
  /// 1 行の上限（これを超える行は壊れた相手として切る）
  private static let maxLine = 256 * 1024
  /// つないでから hello が届くまでの上限（秒）
  private static let helloTimeout = 5.0

  private let path: String
  private let secret: [UInt8]
  private let queue: DispatchQueue
  private var listenFD: Int32 = -1
  private var listenSource: DispatchSourceRead?
  private var clients: [Int32: SocketClient] = [:]
  /// 合言葉が合った相手から届いた 1 行（hello を除く）
  var onMessage: (SocketClient, [String: Any]) -> Void = { _, _ in }
  /// 合言葉が合った（ここで状態を返す）
  var onAuthenticated: (SocketClient, [String: Any]) -> Void = { _, _ in }
  /// つながっている相手の数が変わった
  var onClientsChanged: () -> Void = {}

  init(path: String, secret: String, queue: DispatchQueue) {
    self.path = path
    self.secret = Array(secret.utf8)
    self.queue = queue
  }

  /// 合言葉が合った相手の数
  var authenticatedCount: Int { clients.values.filter(\.authenticated).count }
  var roles: [String] { clients.values.filter(\.authenticated).map(\.role).sorted() }

  static func address(_ path: String) -> sockaddr_un? {
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else { return nil }
    withUnsafeMutableBytes(of: &address.sun_path) { raw in
      raw.copyBytes(from: bytes)
      raw[bytes.count] = 0
    }
    return address
  }

  /// ほかの録音のコマンドがこのソケットで動いているか（つなげたら動いている）
  static func isLive(_ path: String) -> Bool {
    guard var address = address(path) else { return false }
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    defer { Darwin.close(fd) }
    return withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } } == 0
  }

  func start() throws {
    guard var address = Self.address(path) else { throw RecorderError.socket("path_too_long") }
    unlink(path)
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    guard fd >= 0 else { throw RecorderError.socket("socket(\(errno))") }
    // ソケットのファイルを自分だけが読み書きできる形で作る（フォルダも 0700）
    let previous = umask(0o077)
    let bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
    umask(previous)
    guard bound == 0, listen(fd, 8) == 0 else {
      Darwin.close(fd)
      throw RecorderError.socket("bind(\(errno))")
    }
    chmod(path, 0o600)
    _ = fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK)
    listenFD = fd
    let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: queue)
    source.setEventHandler { [weak self] in self?.accept() }
    source.setCancelHandler { Darwin.close(fd) }
    source.resume()
    listenSource = source
  }

  /// 受けるのをやめ、相手を切り、ソケットのファイルを消す
  func close() {
    listenSource?.cancel()
    listenSource = nil
    for client in Array(clients.values) { drop(client, notify: false) }
    listenFD = -1
    unlink(path)
  }

  private func accept() {
    while true {
      let fd = Darwin.accept(listenFD, nil, nil)
      guard fd >= 0 else { return }
      var uid: uid_t = 0
      var gid: gid_t = 0
      guard getpeereid(fd, &uid, &gid) == 0, uid == getuid() else {
        Darwin.close(fd)
        continue
      }
      var on: Int32 = 1
      setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
      _ = fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK)
      let client = SocketClient(fd: fd, now: ProcessInfo.processInfo.systemUptime)
      let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: queue)
      source.setEventHandler { [weak self, weak client] in
        guard let self, let client else { return }
        self.read(client)
      }
      // 閉じるのは見張りを外し終えてから（外す前に閉じると、同じ番号の別のつなぎを読んでしまう）
      source.setCancelHandler { Darwin.close(fd) }
      client.source = source
      clients[fd] = client
      source.resume()
    }
  }

  private func read(_ client: SocketClient) {
    var chunk = [UInt8](repeating: 0, count: 16 * 1024)
    let count = Darwin.read(client.fd, &chunk, chunk.count)
    if count == 0 || (count < 0 && errno != EAGAIN && errno != EINTR) {
      drop(client)
      return
    }
    guard count > 0 else { return }
    client.buffer.append(contentsOf: chunk[0..<count])
    client.lastHeard = ProcessInfo.processInfo.systemUptime
    while let newline = client.buffer.firstIndex(of: 0x0a) {
      let line = client.buffer[client.buffer.startIndex..<newline]
      client.buffer.removeSubrange(client.buffer.startIndex...newline)
      guard let object = try? JSONSerialization.jsonObject(with: line), let message = object as? [String: Any] else {
        send(client, ["type": "error", "code": "bad_message"])
        continue
      }
      handle(client, message)
      if clients[client.fd] == nil { return }
    }
    if client.buffer.count > Self.maxLine { drop(client) }
  }

  private func handle(_ client: SocketClient, _ message: [String: Any]) {
    if client.authenticated {
      onMessage(client, message)
      return
    }
    // 初めの 1 行は hello だけ。合言葉は長さで差が出ないように比べる
    guard message["type"] as? String == "hello", let given = message["secret"] as? String, constantTimeEqual(Array(given.utf8), secret) else {
      send(client, ["type": "denied"])
      drop(client)
      return
    }
    client.authenticated = true
    client.role = (message["role"] as? String).map { String($0.prefix(16)) } ?? "?"
    onAuthenticated(client, message)
    onClientsChanged()
  }

  /// 黙ったままの相手と、hello を送らない相手を切る（作業の列から定期に呼ぶ）
  /// 黙った相手を切る（keep の役目は、合言葉を済ませていれば黙っても切らない）
  func expire(silence: TimeInterval, keep: String) {
    let now = ProcessInfo.processInfo.systemUptime
    for client in Array(clients.values) {
      if client.authenticated && client.role == keep { continue }
      let limit = client.authenticated ? silence : Self.helloTimeout
      if now - (client.authenticated ? client.lastHeard : client.connectedAt) > limit {
        log("応答のない相手を切った: \(client.role)")
        drop(client)
      }
    }
  }

  func send(_ client: SocketClient, _ message: [String: Any]) {
    guard let line = jsonLine(message) else { return }
    write(client, line)
  }

  /// 合言葉が合った相手すべてに送る
  func broadcast(_ message: [String: Any]) {
    guard let line = jsonLine(message) else { return }
    for client in Array(clients.values) where client.authenticated { write(client, line) }
  }

  /// 書き切れない相手（読まずに詰まっている）は切る（知らせは短いので、詰まるのは固まった相手だけ）
  private func write(_ client: SocketClient, _ data: Data) {
    let written = data.withUnsafeBytes { Darwin.write(client.fd, $0.baseAddress, data.count) }
    if written != data.count { drop(client) }
  }

  private func drop(_ client: SocketClient, notify: Bool = true) {
    guard clients.removeValue(forKey: client.fd) != nil else { return }
    client.source?.cancel()
    if notify && client.authenticated { onClientsChanged() }
  }
}

func constantTimeEqual(_ a: [UInt8], _ b: [UInt8]) -> Bool {
  guard a.count == b.count else { return false }
  var difference: UInt8 = 0
  for i in 0..<a.count { difference |= a[i] ^ b[i] }
  return difference == 0
}

/// 1 行の JSON（終わりに改行）
func jsonLine(_ value: [String: Any]) -> Data? {
  guard var data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) else { return nil }
  data.append(0x0a)
  return data
}
