import CoreText
import Foundation
import UIKit

/// Titles and captions.
extension EditorCompositor {
  static func drawText(_ layer: [String: Any], sources: [String: String], identity: EditorMediaIdentity,
                               in context: CGContext, width: Int, height: Int) throws {
    guard let item = layer["item"] as? [String: Any], let presentation = layer["presentation"] as? [String: Any],
          let text = presentation["text"] as? String, !text.isEmpty, text.utf8.count <= 4_000,
          let transform = layer["transform"] as? [String: Any], let x = number(transform["x"]),
          let y = number(transform["y"]), let scale = number(transform["scale"]),
          let rotation = number(transform["rotation"]), let opacity = number(transform["opacity"]) else { return }
    if let shown = presentation["shown"] as? Int, shown <= 0 { return }
    let style = item["style"] as? [String: Any] ?? [:], size = max(8, CGFloat(height) * CGFloat(number(item["size"]) ?? 6) / 100)
    let family = style["font"] as? String ?? "sans-serif", weight = style["weight"] as? String == "normal" ? UIFont.Weight.regular : .bold
    let base: UIFont
    if family == "sans-serif" { base = UIFont.systemFont(ofSize: size, weight: weight) }
    else if family == "serif" { base = UIFont(descriptor: UIFontDescriptor.preferredFontDescriptor(withTextStyle: .body).withDesign(.serif)!, size: size) }
    else if family == "monospace" { base = UIFont.monospacedSystemFont(ofSize: size, weight: weight) }
    else if family == "rounded" {
      let system = UIFont.systemFont(ofSize: size, weight: weight)
      base = system.fontDescriptor.withDesign(.rounded).map { UIFont(descriptor: $0, size: size) } ?? system
    }
    else if EditorFonts.shipped[family] != nil {
      guard let chosen = EditorFonts.font(family, size: size, bold: weight == .bold, italic: style["italic"] as? Bool == true) else {
        throw EditorMediaFailure.result(.invalidInput, "custom-font-unavailable")
      }
      base = chosen
    }
    else if family.hasPrefix("VXFont_") {
      guard let metadata = layer["customFont"] as? [String: Any], metadata["family"] as? String == family,
            let sha = metadata["sha256"] as? String, sha.count == 64,
            family == "VXFont_\(sha)", let format = metadata["format"] as? String,
            ["ttf", "otf", "woff", "woff2"].contains(format), let expected = metadata["bytes"] as? Int,
            expected >= 12, expected <= 2 * 1024 * 1024, let uri = sources[family], let url = URL(string: uri), url.isFileURL,
            let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
        throw EditorMediaFailure.result(.invalidInput, "custom-font-unavailable")
      }
      let expectedFolder = documents.appendingPathComponent("veyrnox-editor-fonts", isDirectory: true)
        .appendingPathComponent(identity.account, isDirectory: true).appendingPathComponent(identity.project, isDirectory: true)
        .resolvingSymlinksInPath().standardizedFileURL
      let resolved = url.resolvingSymlinksInPath().standardizedFileURL
      guard resolved.deletingLastPathComponent() == expectedFolder,
            resolved.lastPathComponent == "\(sha).\(format)",
            (try? resolved.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]))?.isRegularFile == true,
            (try? resolved.resourceValues(forKeys: [.fileSizeKey]).fileSize) == expected else {
        throw EditorMediaFailure.result(.invalidInput, "custom-font-unavailable")
      }
      if let chosen = UIFont(name: family, size: size) { base = chosen }
      else {
        CTFontManagerRegisterFontsForURL(resolved as CFURL, .process, nil)
        guard let descriptors = CTFontManagerCreateFontDescriptorsFromURL(resolved as CFURL) as? [CTFontDescriptor],
              let descriptor = descriptors.first else { throw EditorMediaFailure.result(.unsupportedCodec, "custom-font-unavailable") }
        let registered = CTFontCreateWithFontDescriptor(descriptor, size, nil)
        guard let chosen = UIFont(name: CTFontCopyPostScriptName(registered) as String, size: size) else {
          throw EditorMediaFailure.result(.unsupportedCodec, "custom-font-unavailable")
        }
        base = chosen
      }
    }
    else if let chosen = UIFont(name: family, size: size) { base = chosen }
    else { throw EditorMediaFailure.result(.invalidInput, "custom-font-unavailable") }
    let (lines, lineHeight, y0, alignment, revealBounds, paintBounds) = textLayout(
      base: base, size: size, style: style, item: item, text: text, presentation: presentation,
      width: width, height: height)
    context.saveGState(); defer { context.restoreGState() }
    let itemX = number(item["x"]) ?? 0.5, itemY = number(item["y"]) ?? 0.85
    context.translateBy(x: CGFloat(itemX + x - 0.5) * CGFloat(width), y: CGFloat(itemY + y - 0.5) * CGFloat(height)); context.rotate(by: CGFloat(rotation * .pi / 180)); context.scaleBy(x: CGFloat(scale), y: CGFloat(scale)); context.setAlpha(CGFloat(opacity))
    if let reveal = layer["reveal"] as? [String: Any] { clipReveal(reveal, rect: revealBounds, context: context) }
    UIGraphicsPushContext(context); defer { UIGraphicsPopContext() }
    let backgroundOpacity = CGFloat(number(style["backgroundOpacity"]) ?? 0)
    for (index, entry) in lines.enumerated() {
      let (line, drawnWidth, squeeze) = entry, lineY = y0 + CGFloat(index) * lineHeight
      let left = alignment == "left" ? 0 : alignment == "right" ? -drawnWidth : -drawnWidth / 2
      if backgroundOpacity > 0 {
        context.setFillColor(color(style["background"] as? String ?? "#000000").withAlphaComponent(backgroundOpacity).cgColor)
        context.fill(CGRect(x: left - 8, y: lineY - lineHeight / 2, width: drawnWidth + 16, height: lineHeight))
      }
      let place = CGAffineTransform(translationX: left, y: lineY - lineHeight / 2).scaledBy(x: squeeze, y: 1)
      context.saveGState(); context.concatenate(place)
      paintLine(line, in: context, within: paintBounds.applying(place.inverted()))
      context.restoreGState()
    }
  }

  /// The outline lies behind the letters, and one shadow behind both. Drawn together, the outline would
  /// cross the letters, and a highlighted word would drop its shadow on the word before it.
  /// Without the area, the layer for the shadow would be as large as the frame.
  private static func paintLine(_ line: NSAttributedString, in context: CGContext, within area: CGRect) {
    guard line.length > 0 else { return }
    let all = NSRange(location: 0, length: line.length)
    let strokeWidth = line.attribute(.strokeWidth, at: 0, effectiveRange: nil) as? CGFloat ?? 0
    let shadow = line.attribute(.shadow, at: 0, effectiveRange: nil) as? NSShadow
    let shade = (shadow?.shadowColor as? UIColor).flatMap { $0.cgColor.alpha > 0 ? $0.cgColor : nil }
    let letters = NSMutableAttributedString(attributedString: line)
    letters.removeAttribute(.strokeWidth, range: all); letters.removeAttribute(.shadow, range: all)
    if let shadow, let shade {
      context.setShadow(offset: shadow.shadowOffset, blur: shadow.shadowBlurRadius, color: shade)
      context.beginTransparencyLayer(in: area, auxiliaryInfo: nil)
    }
    if strokeWidth != 0 {
      let outline = NSMutableAttributedString(attributedString: letters)
      outline.addAttributes([.strokeWidth: abs(strokeWidth), .underlineStyle: 0], range: all)
      outline.draw(at: .zero)
    }
    letters.draw(at: .zero)
    if shade != nil { context.endTransparencyLayer() }
  }

  // Measure exactly the lines used by the painter, including fallback fonts and kerning.
  private static func textLayout(base: UIFont, size: CGFloat, style: [String: Any], item: [String: Any],
                                 text: String, presentation: [String: Any], width: Int, height: Int)
    -> (lines: [(NSMutableAttributedString, CGFloat, CGFloat)], step: CGFloat, y0: CGFloat,
        alignment: String, reveal: CGRect, paint: CGRect) {
    var traits = base.fontDescriptor.symbolicTraits
    // The rounded font has no slanted letters on the website, so it stays upright here too.
    if style["italic"] as? Bool == true, style["font"] as? String != "rounded" { traits.insert(.traitItalic) }
    if style["weight"] as? String != "normal" { traits.insert(.traitBold) }
    let font = base.fontDescriptor.withSymbolicTraits(traits).map { UIFont(descriptor: $0, size: size) } ?? base
    let foreground = color(style["color"] as? String ?? "#ffffff")
    let paragraph = NSMutableParagraphStyle(); paragraph.alignment = style["align"] as? String == "left" ? .left : style["align"] as? String == "right" ? .right : .center
    paragraph.lineHeightMultiple = CGFloat(number(style["lineHeight"]) ?? 1.2)
    // A shadow ignores the flip that puts the frame's top first, so down is negative here.
    let shadow = NSShadow(); shadow.shadowColor = color(style["shadowColor"] as? String ?? "#000000").withAlphaComponent(CGFloat(number(style["shadowOpacity"]) ?? 0)); shadow.shadowBlurRadius = CGFloat(number(style["shadowBlur"]) ?? 4) * CGFloat(height) / 720; shadow.shadowOffset = CGSize(width: CGFloat(number(style["shadowX"]) ?? 2) * CGFloat(height) / 720, height: -CGFloat(number(style["shadowY"]) ?? 2) * CGFloat(height) / 720)
    let strokeWidth = number(style["strokeWidth"]) ?? 0
    let attributed = NSMutableAttributedString(string: text, attributes: [.font: font, .foregroundColor: foreground,
      .paragraphStyle: paragraph, .kern: CGFloat(number(style["letterSpacing"]) ?? 0) * CGFloat(height) / 720,
      .shadow: shadow, .strokeColor: color(style["stroke"] as? String ?? "#000000"), .strokeWidth: -CGFloat(strokeWidth),
      .underlineStyle: style["underline"] as? Bool == true ? NSUnderlineStyle.single.rawValue : 0])
    if let ranges = presentation["ranges"] as? [[String: Any]] {
      let highlight = color((item["wordStyle"] as? [String: Any])?["color"] as? String ?? "#ffe66d")
      for range in ranges { if let from = range["from"] as? Int, let to = range["to"] as? Int, from >= 0, to > from, to <= attributed.length { attributed.addAttribute(.foregroundColor, value: highlight, range: NSRange(location: from, length: to - from)) } }
    }
    // The whole text is laid out; the part not uncovered yet is clear, so nothing moves as it appears.
    if let shown = presentation["shown"] as? Int, shown >= 0, shown < attributed.length {
      let covered = NSRange(location: shown, length: attributed.length - shown)
      attributed.addAttributes([.foregroundColor: UIColor.clear, .strokeColor: UIColor.clear, .underlineStyle: 0], range: covered)
      attributed.removeAttribute(.shadow, range: covered)
    }
    let lineHeight = size * CGFloat(number(style["lineHeight"]) ?? 1.2), maxWidth = CGFloat(width) * 0.92
    let rawLines = text.components(separatedBy: "\n")
    var offset = 0, lines: [(NSMutableAttributedString, CGFloat, CGFloat)] = []
    for rawLine in rawLines {
      let length = (rawLine as NSString).length
      let line = NSMutableAttributedString(attributedString: attributed.attributedSubstring(from: NSRange(location: offset, length: length)))
      let natural = max(1, ceil(line.boundingRect(with: CGSize(width: .greatestFiniteMagnitude, height: lineHeight * 2),
        options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil).width))
      lines.append((line, min(natural, maxWidth), min(1, maxWidth / natural))); offset += length + 1
    }
    let y0 = -CGFloat(max(0, lines.count - 1)) * lineHeight / 2
    // Distinguish baseline spacing from the space needed to paint a line.
    // UIKit draws each independent line at its natural height, with the same
    // anchor for all words of a given style (including descenders).
    let halo = size * CGFloat(abs(strokeWidth)) / 100 + 2
    let padX = halo + abs(shadow.shadowOffset.width) + 3 * shadow.shadowBlurRadius
    let padY = halo + abs(shadow.shadowOffset.height) + 3 * shadow.shadowBlurRadius
    let alignment = style["align"] as? String ?? "center"
    var revealBounds = CGRect.null, paintBounds = CGRect.null
    let shadowVisible = (number(style["shadowOpacity"]) ?? 0) > 0
    for (index, entry) in lines.enumerated() {
      let (line, drawnWidth, squeeze) = entry
      let left = alignment == "left" ? 0 : alignment == "right" ? -drawnWidth : -drawnWidth / 2
      let top = y0 + CGFloat(index) * lineHeight - lineHeight / 2
      let ink = line.boundingRect(with: CGSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude),
        options: [.usesLineFragmentOrigin, .usesFontLeading, .usesDeviceMetrics], context: nil)
      let typographic = line.size()
      let box = ink.union(CGRect(origin: .zero, size: typographic))
      let painted = CGRect(x: left + box.minX * squeeze, y: top + box.minY,
                           width: box.width * squeeze, height: box.height)
      let padded = painted.insetBy(dx: -padX, dy: -padY)
      revealBounds = revealBounds.union(padded)
      paintBounds = paintBounds.union(shadowVisible ? padded : painted.insetBy(dx: -halo, dy: -halo))
      if (number(style["backgroundOpacity"]) ?? 0) > 0 {
        paintBounds = paintBounds.union(CGRect(x: left - 8, y: top, width: drawnWidth + 16, height: lineHeight))
      }
    }
    return (lines, lineHeight, y0, alignment, revealBounds, paintBounds)
  }

  // addText creates a centered, size-6 system title with no custom style.
  static func measureTitle(_ text: String, width: Int, height: Int) -> [String: Double] {
    guard !text.isEmpty, text.utf8.count <= 800, (2...16384).contains(width),
          (2...16384).contains(height) else { return [:] }
    let w = CGFloat(width), h = CGFloat(height), size = max(8, h * 6 / 100)
    let layout = textLayout(base: UIFont.systemFont(ofSize: size, weight: .bold), size: size,
                            style: [:], item: [:], text: text, presentation: [:], width: width, height: height)
    let box = layout.paint
    guard !box.isNull, !box.isInfinite, let scale = layout.lines.map({ $0.2 }).min() else { return [:] }
    return ["scale": Double(scale), "left": Double(box.minX / w), "right": Double(box.maxX / w),
            "top": Double(box.minY / h), "bottom": Double(box.maxY / h)]
  }
}
