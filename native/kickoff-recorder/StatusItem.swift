// Kickoff（メインとコアのどちらも）とつながっていない間だけ出す、録音のコマンド自身のメニューバーの項目。
// その間はほかのアプリの上でも効くキーと Mac の通知が使えないので、経過・止まるまでの残り・知らせをここに出し、「続ける」「止める」を置く。つながったら消す
import AppKit

/// 描く中身（録音の作業の列が作り、AppKit のスレッドで描く）
struct StatusModel {
  var visible: Bool
  var elapsedSeconds: Int
  /// Kickoff とつながらないまま止まるまでの残り（秒）
  var remainingSeconds: Int
  /// 答えを待つ問い（idle・meeting_ended。なければ nil）
  var question: String?
  /// 出した知らせ（新しい順。答えを待たないもの）
  var notices: [String]
  var dev: Bool
}

/// 知らせの種類ごとの文
func noticeText(_ kind: String, _ detail: String?) -> String {
  switch kind {
  case "idle": return "話し声がありません。会議の録音を続けますか？"
  case "meeting_ended": return "会議が終わったようです。止めますか？"
  case "disk_low": return "ディスクの空きが少なくなっています（残り \(detail ?? "?") 分ほど）"
  case "no_system_audio": return "Mac の音を録れていません（許可を確かめてください）"
  case "mic_switched": return "マイクを「\(detail ?? "?")」に切り替えました"
  default: return kind
  }
}

func clockText(_ seconds: Int) -> String {
  let s = max(seconds, 0)
  return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
}

final class RecorderStatusItem: NSObject {
  private var item: NSStatusItem?
  private var model: StatusModel?
  /// 選んだ行（continue・stop）を録音の作業の列へ渡す
  var onSelect: (String) -> Void = { _ in }

  /// AppKit のスレッドで呼ぶ
  func render(_ next: StatusModel) {
    model = next
    guard next.visible else {
      if let item { NSStatusBar.system.removeStatusItem(item) }
      item = nil
      return
    }
    let item = self.item ?? NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    self.item = item
    var title = "● 会議の録音中 \(clockText(next.elapsedSeconds))"
    if next.question != nil || !next.notices.isEmpty { title += " ⚠" }
    if next.dev { title += " DEV" }
    item.button?.title = title
    item.button?.contentTintColor = .systemRed
    item.button?.toolTip = "Kickoff の会議の録音（Kickoff とつながっていません）"
    item.menu = menu(next)
  }

  private func menu(_ model: StatusModel) -> NSMenu {
    let menu = NSMenu()
    menu.autoenablesItems = false
    func info(_ text: String) {
      let row = NSMenuItem(title: text, action: nil, keyEquivalent: "")
      row.isEnabled = false
      menu.addItem(row)
    }
    info("Kickoff とつながっていません")
    info("あと \(clockText(model.remainingSeconds)) で止まります（Kickoff を開くと続きます）")
    if let question = model.question {
      menu.addItem(.separator())
      info(noticeText(question, nil))
    }
    if !model.notices.isEmpty {
      menu.addItem(.separator())
      for text in model.notices.prefix(5) { info(text) }
    }
    menu.addItem(.separator())
    if model.question != nil { menu.addItem(action("続ける", "continue")) }
    menu.addItem(action("会議の録音を止める", "stop"))
    return menu
  }

  private func action(_ title: String, _ id: String) -> NSMenuItem {
    let row = NSMenuItem(title: title, action: #selector(select(_:)), keyEquivalent: "")
    row.target = self
    row.representedObject = id
    row.isEnabled = true
    return row
  }

  @objc private func select(_ sender: NSMenuItem) {
    guard let id = sender.representedObject as? String else { return }
    onSelect(id)
  }
}
