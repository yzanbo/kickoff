// Kickoff のメニューバーの項目（NSStatusItem）を持つ小さな常駐コマンド。Kickoff のメインのプロセスが起動する（src/foundation/desktop/app/statusTray.ts）。
// Electron の Tray では、メニューバーの実際の明るさ（壁紙に合わせて暗くなる・ディスプレイごとに違う）に合わせて色付きの絵を描けず、
// 文字にも 16 色しか付けられないので、AppKit で描く。何を描くか・メニューに何を並べるかは Kickoff が決めて渡し、ここは描くだけ。
//
//   標準入力  1 行 1 JSON の指示（形は src/shared/notifications/menubarHelper.ts の MenubarHelperCommand と同じ）
//   標準出力  1 行 1 JSON の出来事（{"type":"select","id":"…"}。形は同じファイルの MenubarHelperEvent）
//   標準入力が閉じたら（Kickoff が終わった・落ちた）すぐ終わる
import AppKit

// MARK: - 指示の形（menubarHelper.ts と同じ。null は Swift の nil）

struct ColorPair: Decodable {
  let dark: String
  let light: String
}

struct Dot: Decodable {
  /// topLeft・topRight・bottomLeft
  let corner: String
  let color: ColorPair
}

struct TitlePart: Decodable {
  let text: String
  /// nil = メニューバーのふつうの文字の色
  let color: ColorPair?
}

struct MenuEntry: Decodable {
  /// header・separator・item
  let kind: String
  /// 選んだときに返す ID（nil = 選べない行）
  let id: String?
  let title: String?
  /// 右に小さく出す文（プロジェクトの名前）
  let detail: String?
  /// 行の頭の色の点
  let dot: ColorPair?
  /// 行の頭の SF Symbols の名前
  let symbol: String?
  /// ⌘ と合わせて出すキー（"," "q"）
  let shortcut: String?
  /// 入れ子のメニュー（nil = なし。欄のない前の形の指示も nil と読む）
  let submenu: [MenuEntry]?
}

/// 指示の種類だけを先に読む（state のほかは欄を持たない、その場かぎりの指示）
struct CommandKind: Decodable {
  let type: String
}

struct Command: Decodable {
  let type: String
  let dots: [Dot]
  /// 右下の更新の印を描くか
  let update: Bool
  let title: [TitlePart]
  let tooltip: String
  let menu: [MenuEntry]
}

// MARK: - 色

func srgb(_ hex: String) -> NSColor {
  var value: UInt64 = 0
  Scanner(string: String(hex.drop { $0 == "#" })).scanHexInt64(&value)
  return NSColor(srgbRed: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255, blue: CGFloat(value & 0xff) / 255, alpha: 1)
}

func isDark(_ appearance: NSAppearance) -> Bool {
  appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
}

/// 描くときの外観で dark・light を選ぶ色（Kickoff のテーマでなく、メニューバー・メニューの実際の明るさに合わせる）
func dynamicColor(_ pair: ColorPair) -> NSColor {
  let dark = srgb(pair.dark)
  let light = srgb(pair.light)
  return NSColor(name: nil) { isDark($0) ? dark : light }
}

// MARK: - アイコンの絵（大きさは pt。原点は左下）

/// メニューバーの印の大きさ（NSStatusItem の高さに収まる）
let iconSize: CGFloat = 18
/// K の線（build/icon.svg の path と同じ折れ線。座標は SVG の 1024 の目盛りで、y は下向き）
let kLines: [[CGPoint]] = [
  [CGPoint(x: 340, y: 300), CGPoint(x: 340, y: 724)],
  [CGPoint(x: 340, y: 640), CGPoint(x: 680, y: 300)],
  [CGPoint(x: 540, y: 300), CGPoint(x: 680, y: 300), CGPoint(x: 680, y: 440)],
  [CGPoint(x: 500, y: 480), CGPoint(x: 690, y: 724)],
]
/// K の線の太さの半分（SVG の目盛り。アプリのアイコンの 46 より細くし、18pt でも線のすき間がつぶれないようにする）
let kRadius: CGFloat = 40
/// K の高さ（隅の点を置く余白を残す）
let kHeight: CGFloat = 15.5
/// 状態の点の半径・隅からの中心の距離・切り抜く半径（切り抜きで点と K のあいだにすき間を作り、重なっても点が読めるようにする）
let dotRadius: CGFloat = 2.6
let dotInset: CGFloat = 2.6
let dotCutout: CGFloat = 3.5

/// K の線を pt の座標に置く（高さ kHeight で真ん中に。y を上向きに返す）
func kPath() -> (lines: [[CGPoint]], width: CGFloat) {
  let points = kLines.flatMap { $0 }
  let minX = points.map(\.x).min()! - kRadius
  let maxX = points.map(\.x).max()! + kRadius
  let minY = points.map(\.y).min()! - kRadius
  let maxY = points.map(\.y).max()! + kRadius
  let scale = kHeight / (maxY - minY)
  let ox = (iconSize - (maxX - minX) * scale) / 2 - minX * scale
  let oy = (iconSize - (maxY - minY) * scale) / 2 - minY * scale
  let lines = kLines.map { line in line.map { CGPoint(x: ox + $0.x * scale, y: iconSize - (oy + $0.y * scale)) } }
  return (lines, kRadius * 2 * scale)
}

func cornerCenter(_ corner: String) -> CGPoint {
  let right = corner == "topRight"
  let top = corner == "topLeft" || corner == "topRight"
  return CGPoint(x: right ? iconSize - dotInset : dotInset, y: top ? iconSize - dotInset : dotInset)
}

func circle(_ center: CGPoint, _ radius: CGFloat) -> CGRect {
  CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2)
}

/// 右下の丸と矢印を描く（Pin シリーズの AppIcon.swift の drawUpdateBadge と同じ形と値。18pt の印のときの値で、印の大きさに合わせて伸び縮みする）。
/// 丸の色は K と同じ（テンプレート画像のときは形だけが使われる）
func drawUpdateBadge(in context: CGContext, rect: CGRect, color: NSColor) {
  let unit = rect.width / 18
  /// 丸の中心の、右下の角からの距離
  let inset: CGFloat = 5.0
  /// 切り抜く半径（丸の半径より 1.1 大きくして、印の本体とのあいだにすき間を作る）
  let cutoutRadius: CGFloat = 6.1
  /// 丸の半径
  let badgeRadius: CGFloat = 5.0
  /// 矢印の倍率（下の矢印の座標と線の太さに掛ける）
  let arrow: CGFloat = 1.2
  let center = CGPoint(x: rect.maxX - inset * unit, y: rect.minY + inset * unit)
  func point(_ dx: CGFloat, _ dy: CGFloat) -> CGPoint {
    CGPoint(x: center.x + dx * arrow * unit, y: center.y + dy * arrow * unit)
  }
  // 丸の周りを切り抜く
  context.setBlendMode(.clear)
  context.fillEllipse(in: circle(center, cutoutRadius * unit))
  // 丸
  context.setBlendMode(.normal)
  context.setFillColor(color.cgColor)
  context.fillEllipse(in: circle(center, badgeRadius * unit))
  // 下向きの矢印を、丸から抜く
  context.setBlendMode(.clear)
  context.setLineWidth(1.4 * arrow * unit)
  context.setLineCap(.round)
  context.setLineJoin(.round)
  let tip = point(0, -2.0)
  context.move(to: point(0, 2.3))
  context.addLine(to: tip)
  context.move(to: point(-1.9, -0.1))
  context.addLine(to: tip)
  context.addLine(to: point(1.9, -0.1))
  context.strokePath()
  context.setBlendMode(.normal)
}

/// メニューバーのアイコン。点がなければテンプレート画像（明るさは macOS が合わせる）。
/// 点があるときは、描くときの外観（ボタンの effectiveAppearance = そのディスプレイのメニューバーの明るさ）で K を白か黒にし、点の色を選ぶ
func makeIcon(dots: [Dot], update: Bool, description: String) -> NSImage {
  let template = dots.isEmpty
  let image = NSImage(size: NSSize(width: iconSize, height: iconSize), flipped: false) { rect in
    guard let context = NSGraphicsContext.current?.cgContext else { return false }
    let dark = isDark(NSAppearance.currentDrawing())
    let ink: NSColor = template || !dark ? .black : .white
    let k = kPath()
    context.setStrokeColor(ink.cgColor)
    context.setLineWidth(k.width)
    context.setLineCap(.round)
    context.setLineJoin(.round)
    for line in k.lines {
      context.move(to: line[0])
      for p in line.dropFirst() { context.addLine(to: p) }
    }
    context.strokePath()
    // 点の周りを切り抜く
    context.setBlendMode(.clear)
    for dot in dots { context.fillEllipse(in: circle(cornerCenter(dot.corner), dotCutout)) }
    context.setBlendMode(.normal)
    if update { drawUpdateBadge(in: context, rect: rect, color: ink) }
    for dot in dots {
      context.setFillColor(srgb(dark ? dot.color.dark : dot.color.light).cgColor)
      context.fillEllipse(in: circle(cornerCenter(dot.corner), dotRadius))
    }
    return true
  }
  image.isTemplate = template
  // 外観が変わったら描き直させる（絵の中の白黒・色は描くときの外観で選ぶため、前の外観で描いたものを使い回さない）
  image.cacheMode = .never
  image.accessibilityDescription = description
  return image
}

/// メニューの行の頭の色の点（描くときのメニューの外観で色を選ぶ）
func dotImage(_ pair: ColorPair) -> NSImage {
  let color = dynamicColor(pair)
  let image = NSImage(size: NSSize(width: 12, height: 12), flipped: false) { rect in
    color.setFill()
    NSBezierPath(ovalIn: rect.insetBy(dx: 2, dy: 2)).fill()
    return true
  }
  image.cacheMode = .never
  return image
}

// MARK: - 出来事

func emit(_ value: [String: Any]) {
  guard var data = try? JSONSerialization.data(withJSONObject: value) else { return }
  data.append(0x0a)
  // Kickoff が終わったあとに書いても落ちない（読み手がいなければ捨てる。じきに標準入力が閉じて終わる）
  try? FileHandle.standardOutput.write(contentsOf: data)
}

// MARK: - メニューバーの項目

final class StatusItemController: NSObject, NSMenuDelegate {
  private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
  /// 最後に届いた指示（届く前は nil = 点も数もない K だけ）
  private var command: Command?
  private var appearanceObservation: NSKeyValueObservation?
  /// 最後に描いたときのメニューバーの明るさ（描く前は nil）
  private var renderedDark: Bool?

  override init() {
    super.init()
    let menu = NSMenu()
    menu.delegate = self
    menu.autoenablesItems = false
    statusItem.menu = menu
    statusItem.button?.imagePosition = .imageLeft
    // メニューバーの明るさが変わった（壁紙・ダーク / ライト・別のディスプレイへ移った）ら描き直す
    appearanceObservation = statusItem.button?.observe(\.effectiveAppearance) { [weak self] _, _ in
      DispatchQueue.main.async { self?.appearanceChanged() }
    }
    render()
  }

  /// 明るさが前に描いたときと同じなら描き直さない。絵・文字・説明を入れ替えると、明るさが同じでも effectiveAppearance の知らせが届くので、
  /// 知らせのたびに描くと描き直しが止まらない（CPU を使い切り、メニューバーを描き直し続けるので、ほかのアプリでもカーソルが矢印に戻ってちらつく）
  private func appearanceChanged() {
    guard let button = statusItem.button, isDark(button.effectiveAppearance) != renderedDark else { return }
    render()
  }

  func apply(_ next: Command) {
    command = next
    render()
  }

  /// メニューを開く（項目を押したのと同じ。ほかのアプリが前にあっても開く）
  func openMenu() {
    statusItem.button?.performClick(nil)
  }

  private func render() {
    guard let button = statusItem.button else { return }
    renderedDark = isDark(button.effectiveAppearance)
    let tooltip = command?.tooltip ?? "Kickoff"
    button.image = makeIcon(dots: command?.dots ?? [], update: command?.update ?? false, description: tooltip)
    button.attributedTitle = title(command?.title ?? [])
    button.toolTip = tooltip
  }

  /// アイコンの右の文字（数は状態の色で等幅の数字、DEV はふつうの文字の色）
  private func title(_ parts: [TitlePart]) -> NSAttributedString {
    let result = NSMutableAttributedString()
    guard !parts.isEmpty else { return result }
    let font = NSFont.monospacedDigitSystemFont(ofSize: NSFont.menuBarFont(ofSize: 0).pointSize, weight: .regular)
    for part in parts {
      // 先頭の空白は絵と文字のすき間
      result.append(NSAttributedString(string: " ", attributes: [.font: font]))
      var attributes: [NSAttributedString.Key: Any] = [.font: font]
      if let color = part.color { attributes[.foregroundColor] = dynamicColor(color) }
      result.append(NSAttributedString(string: part.text, attributes: attributes))
    }
    return result
  }

  /// メニューを開くたびに、最新の指示から作り直す（開いたときの数・設定に合わせるため）
  func menuNeedsUpdate(_ menu: NSMenu) {
    fill(menu, entries: command?.menu ?? [])
  }

  /// メニュー 1 つ分の行を並べる（入れ子のメニューも同じ並べ方。右に小さく出す文はメニューごとにそろえる）
  private func fill(_ menu: NSMenu, entries: [MenuEntry]) {
    menu.removeAllItems()
    let font = NSFont.menuFont(ofSize: 0)
    let detailFont = NSFont.menuFont(ofSize: NSFont.smallSystemFontSize)
    // 右に小さく出す文を、いちばん長い名前の右にそろえる
    let withDetail = entries.filter { $0.detail != nil }
    let titleWidth = withDetail.map { NSAttributedString(string: $0.title ?? "", attributes: [.font: font]).size().width }.max() ?? 0
    let detailWidth = withDetail.map { NSAttributedString(string: $0.detail ?? "", attributes: [.font: detailFont]).size().width }.max() ?? 0
    let tabStop = ceil(titleWidth + 24 + detailWidth)
    for entry in entries {
      switch entry.kind {
      case "separator":
        menu.addItem(.separator())
      case "header":
        if #available(macOS 14.0, *) {
          menu.addItem(.sectionHeader(title: entry.title ?? ""))
        } else {
          let header = NSMenuItem(title: entry.title ?? "", action: nil, keyEquivalent: "")
          header.isEnabled = false
          menu.addItem(header)
        }
      default:
        menu.addItem(item(entry, font: font, detailFont: detailFont, tabStop: tabStop))
      }
    }
  }

  private func item(_ entry: MenuEntry, font: NSFont, detailFont: NSFont, tabStop: CGFloat) -> NSMenuItem {
    let item = NSMenuItem(title: entry.title ?? "", action: entry.id == nil ? nil : #selector(select(_:)), keyEquivalent: entry.shortcut ?? "")
    item.target = self
    item.representedObject = entry.id
    // 入れ子のある行は、選べなくても開けるようにする（行そのものは選ばれない）
    item.isEnabled = entry.id != nil || entry.submenu != nil
    if entry.shortcut != nil { item.keyEquivalentModifierMask = .command }
    if let dot = entry.dot { item.image = dotImage(dot) }
    if let symbol = entry.symbol { item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
    if let detail = entry.detail {
      let style = NSMutableParagraphStyle()
      style.tabStops = [NSTextTab(textAlignment: .right, location: tabStop)]
      let text = NSMutableAttributedString(string: entry.title ?? "", attributes: [.font: font, .paragraphStyle: style])
      text.append(NSAttributedString(string: "\t" + detail, attributes: [.font: detailFont, .foregroundColor: NSColor.secondaryLabelColor, .paragraphStyle: style]))
      item.attributedTitle = text
    }
    if let entries = entry.submenu {
      let submenu = NSMenu()
      submenu.autoenablesItems = false
      fill(submenu, entries: entries)
      item.submenu = submenu
    }
    return item
  }

  @objc private func select(_ sender: NSMenuItem) {
    guard let id = sender.representedObject as? String else { return }
    emit(["type": "select", "id": id])
  }
}

// MARK: - 起動

// 読み手（Kickoff）が先に終わっても、書いたときのシグナルで落ちない（落ちると診断の記録が残る。標準入力が閉じて終わるのを待つ）
signal(SIGPIPE, SIG_IGN)
let app = NSApplication.shared
// Dock・⌘Tab に出さない
app.setActivationPolicy(.accessory)
let controller = StatusItemController()

Thread.detachNewThread {
  while let line = readLine() {
    guard let data = line.data(using: .utf8) else { continue }
    do {
      let kind = try JSONDecoder().decode(CommandKind.self, from: data)
      if kind.type == "openMenu" {
        DispatchQueue.main.async { controller.openMenu() }
        continue
      }
      // 知らない指示は読み飛ばす（新しい Kickoff と前の補助コマンドの組み合わせの逆も同じ）
      guard kind.type == "state" else { continue }
      let command = try JSONDecoder().decode(Command.self, from: data)
      DispatchQueue.main.async { controller.apply(command) }
    } catch {
      FileHandle.standardError.write("指示を読めません: \(error)\n".data(using: .utf8)!)
    }
  }
  // 標準入力が閉じた = Kickoff が終わった・落ちた。メニューバーの項目を残さない
  exit(0)
}

app.run()
