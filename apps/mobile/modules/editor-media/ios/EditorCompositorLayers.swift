import CoreImage
import Foundation
import UIKit

/// The background, the reveals and masks, and the effects painted over a layer.
extension EditorCompositor {
  static func drawBackground(clip: [String: Any], visual: [String: Any], source: StoredPicture,
                                     sources: [String: String], identity: EditorMediaIdentity,
                                     context: CGContext, width: Int, height: Int, alpha: CGFloat) throws {
    guard let background = clip["background"] as? [String: Any], let type = background["type"] as? String, type != "none" else { return }
    context.saveGState(); defer { context.restoreGState() }
    context.setAlpha(alpha); context.setBlendMode(.normal)
    if let transition = visual["transition"] as? [String: Any], let wipe = transition["wipe"] as? [String: Any] {
      clipWipe(wipe, rect: CGRect(x: 0, y: 0, width: width, height: height), context: context)
    }
    if let transition = visual["transition"] as? [String: Any], let shape = transition["shape"] as? [String: Any] {
      clipTransitionShape(shape, rect: CGRect(x: 0, y: 0, width: width, height: height), context: context)
    }
    let backgroundRect = CGRect(x: 0, y: 0, width: width, height: height)
    if type == "gradient" {
      let first = color(background["color"] as? String ?? "#000000").cgColor
      let second = color(background["secondaryColor"] as? String ?? "#4B2BFF").cgColor
      if let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: [first, second] as CFArray, locations: [0, 1]) {
        let radians = CGFloat(number(background["angle"]) ?? 135) * .pi / 180
        let center = CGPoint(x: CGFloat(width) / 2, y: CGFloat(height) / 2)
        let radius = hypot(CGFloat(width), CGFloat(height)) / 2
        let vector = CGPoint(x: cos(radians) * radius, y: sin(radians) * radius)
        context.drawLinearGradient(gradient, start: CGPoint(x: center.x - vector.x, y: center.y - vector.y),
          end: CGPoint(x: center.x + vector.x, y: center.y + vector.y), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
      }
    } else {
      context.setFillColor(color(background["color"] as? String ?? "#000000").cgColor)
      context.fill(backgroundRect)
    }
    var picture: StoredPicture?
    if type == "blur" { picture = source }
    else if type == "image", let media = visual["backgroundMedia"] as? [String: Any], media["kind"] as? String == "graphic",
            let graphic = media["graphic"] as? [String: Any] { picture = StoredPicture(try graphicImage(graphic)) }
    else if type == "image", let mediaId = background["mediaId"] as? String, let uri = sources[mediaId],
            let url = try? EditorMediaPaths.shared.inputURL(uri, identity: identity) { picture = try? sourceImage(url, at: 0) }
    else if type == "video", let mediaId = background["mediaId"] as? String, let uri = sources[mediaId],
            let url = try? EditorMediaPaths.shared.inputURL(uri, identity: identity) {
      picture = try? sourceImage(url, at: number(visual["sourceTimeSeconds"]) ?? 0)
    }
    guard let picture else { return }
    let crop: CGRect
    if type == "blur", let value = visual["crop"] as? [String: Any] {
      crop = CGRect(x: CGFloat(number(value["x"]) ?? 0) * CGFloat(picture.width), y: CGFloat(number(value["y"]) ?? 0) * CGFloat(picture.height),
        width: CGFloat(number(value["width"]) ?? 1) * CGFloat(picture.width), height: CGFloat(number(value["height"]) ?? 1) * CGFloat(picture.height)).integral
        .intersection(CGRect(x: 0, y: 0, width: picture.width, height: picture.height))
    } else { crop = CGRect(x: 0, y: 0, width: picture.width, height: picture.height) }
    guard crop.width >= 1, crop.height >= 1 else { throw EditorMediaFailure.result(.corruptMedia, "background-crop-failed") }
    let pad = type == "blur" ? CGFloat(number(background["blur"]) ?? 18) * CGFloat(height) / 720 * 3 : 0
    let factor = max((CGFloat(width) + pad * 2) / crop.width, (CGFloat(height) + pad * 2) / crop.height)
    let whole = CGSize(width: max(1, (crop.width * factor).rounded()), height: max(1, (crop.height * factor).rounded()))
    let prepared = bounded(whole.width, whole.height)
    let stretchX = whole.width / CGFloat(prepared.width), stretchY = whole.height / CGFloat(prepared.height)
    guard let scaled = resized(picture, part: crop, width: prepared.width, height: prepared.height) else { throw EditorMediaFailure.result(.corruptMedia, "background-scale-failed") }
    var rendered = scaled
    if type == "blur" {
      let ciImage = CIImage(cgImage: scaled)
      let filter = CIFilter(name: "CIGaussianBlur")!; filter.setValue(ciImage, forKey: kCIInputImageKey)
      filter.setValue(min(60, number(background["blur"]) ?? 18) * Double(height) / 720 / Double(max(stretchX, stretchY)), forKey: kCIInputRadiusKey)
      let blurred = filter.outputImage ?? ciImage
      rendered = try coreImage(blurred, from: blurred.extent)
    }
    let renderedWidth = CGFloat(rendered.width) * stretchX, renderedHeight = CGFloat(rendered.height) * stretchY
    drawUpright(rendered, in: CGRect(x: (CGFloat(width) - renderedWidth) / 2,
      y: (CGFloat(height) - renderedHeight) / 2, width: renderedWidth, height: renderedHeight), context)
  }

  static func clipReveal(_ reveal: [String: Any], rect: CGRect, context: CGContext) {
    guard let x = number(reveal["x"]), let y = number(reveal["y"]), let w = number(reveal["width"]), let h = number(reveal["height"]),
          x != 0 || y != 0 || w != 1 || h != 1 else { return }
    context.clip(to: CGRect(x: rect.minX + CGFloat(x) * rect.width, y: rect.minY + CGFloat(y) * rect.height,
      width: CGFloat(w) * rect.width, height: CGFloat(h) * rect.height))
  }

  static func clipWipe(_ wipe: [String: Any], rect: CGRect, context: CGContext) {
    let p = CGFloat(min(1, max(0, number(wipe["progress"]) ?? 0))), direction = wipe["direction"] as? String ?? "left"
    let area: CGRect
    switch direction {
    case "right": area = CGRect(x: rect.maxX - rect.width * p, y: rect.minY, width: rect.width * p, height: rect.height)
    case "up": area = CGRect(x: rect.minX, y: rect.maxY - rect.height * p, width: rect.width, height: rect.height * p)
    case "down": area = CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height * p)
    default: area = CGRect(x: rect.minX, y: rect.minY, width: rect.width * p, height: rect.height)
    }
    context.clip(to: area)
  }

  static func clipTransitionShape(_ shape: [String: Any], rect: CGRect, context: CGContext) {
    let p = CGFloat(min(1, max(0, number(shape["progress"]) ?? 0))), kind = shape["kind"] as? String ?? ""
    context.beginPath()
    switch kind {
    case "iris-open": let radius = hypot(rect.width, rect.height) / 2 * p; context.addEllipse(in: CGRect(x: rect.midX - radius, y: rect.midY - radius, width: radius * 2, height: radius * 2))
    case "iris-close": let radius = hypot(rect.width, rect.height) / 2 * (1 - p); context.addRect(rect); context.addEllipse(in: CGRect(x: rect.midX - radius, y: rect.midY - radius, width: radius * 2, height: radius * 2)); context.clip(using: .evenOdd); return
    case "barn": context.addRect(CGRect(x: rect.midX - rect.width * p / 2, y: rect.minY, width: rect.width * p, height: rect.height))
    case "blinds": for row in 0..<8 { context.addRect(CGRect(x: rect.minX, y: rect.minY + rect.height * CGFloat(row) / 8, width: rect.width, height: rect.height * p / 8)) }
    case "clock": context.move(to: CGPoint(x: rect.midX, y: rect.midY)); context.addLine(to: CGPoint(x: rect.midX, y: rect.minY)); context.addArc(center: CGPoint(x: rect.midX, y: rect.midY), radius: hypot(rect.width, rect.height) / 2, startAngle: -.pi / 2, endAngle: -.pi / 2 + .pi * 2 * p, clockwise: false); context.closePath()
    case "pixels": for row in 0..<9 { for column in 0..<16 where deterministicHash(column, row) < Double(p) { context.addRect(CGRect(x: rect.minX + rect.width * CGFloat(column) / 16, y: rect.minY + rect.height * CGFloat(row) / 9, width: rect.width / 16, height: rect.height / 9)) } }
    default: context.addRect(rect)
    }
    context.clip()
  }

  private static func deterministicHash(_ x: Int, _ y: Int) -> Double {
    var h = UInt32(truncatingIfNeeded: (x + 1) &* 374_761_393 &+ (y + 1) &* 668_265_263 &+ 2_147_483_629)
    h = (h ^ (h >> 13)) &* 1_274_126_177; h ^= h >> 16
    return Double(h) / 4_294_967_296
  }

  static func drawLightLeak(_ amount: CGFloat, context: CGContext, width: Int, height: Int) {
    let colors = [UIColor(red: 1, green: 0.82, blue: 0.48, alpha: 1).cgColor,
      UIColor(red: 1, green: 0.47, blue: 0.16, alpha: 0.6).cgColor,
      UIColor(red: 1, green: 0.24, blue: 0, alpha: 0).cgColor] as CFArray
    guard let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: colors, locations: [0, 0.5, 1]) else { return }
    context.saveGState(); context.setBlendMode(.screen); context.setAlpha(min(1, amount * 0.85))
    context.drawRadialGradient(gradient, startCenter: CGPoint(x: CGFloat(width) * 0.75, y: CGFloat(height) * 0.25), startRadius: 0,
      endCenter: CGPoint(x: CGFloat(width) * 0.75, y: CGFloat(height) * 0.25), endRadius: CGFloat(max(width, height)), options: [])
    context.restoreGState()
  }

  static func drawEffectOverlay(_ effect: [String: Any], offset: Double, rect: CGRect, source: CGImage, context: CGContext) {
    guard let type = effect["type"] as? String, let intensity = number(effect["intensity"]), intensity > 0 else { return }
    context.saveGState(); defer { context.restoreGState() }
    // The effect covers the picture only, not its see-through parts.
    if [.none, .noneSkipFirst, .noneSkipLast].contains(source.alphaInfo) { context.clip(to: rect) }
    else if let shape = grayMask(source) { clipUpright(to: rect, mask: shape, context) }
    switch type {
    case "negative": context.setBlendMode(.difference); context.setAlpha(CGFloat(intensity)); context.setFillColor(UIColor.white.cgColor); context.fill(rect)
    case "scanlines": context.setFillColor(UIColor(white: 0, alpha: CGFloat(0.08 + 0.22 * intensity)).cgColor); let step = max(3, Int((8 - intensity * 5).rounded())); for y in stride(from: Int(offset) % step, to: Int(rect.height), by: step) { context.fill(CGRect(x: rect.minX, y: rect.minY + CGFloat(y), width: rect.width, height: 1)) }
    case "old-film":
      context.setFillColor(UIColor(white: 0, alpha: CGFloat(0.08 + 0.22 * intensity)).cgColor)
      let step = max(3, Int((8 - intensity * 5).rounded()))
      for y in stride(from: Int(offset) % step, to: Int(rect.height), by: step) {
        context.fill(CGRect(x: rect.minX, y: rect.minY + CGFloat(y), width: rect.width, height: 1))
      }
      context.setFillColor(UIColor(red: 1, green: 246 / 255, blue: 214 / 255, alpha: CGFloat(0.12 * intensity)).cgColor); context.fill(rect)
      context.setFillColor(UIColor(white: 1, alpha: CGFloat(0.35 * intensity)).cgColor)
      for n in 0..<5 { let x = Double((n * 211)) + offset * 17
        let position = x.truncatingRemainder(dividingBy: 997) / 997
        context.fill(CGRect(x: rect.minX + CGFloat(position) * rect.width, y: rect.minY,
          width: max(1, CGFloat(intensity * 2)), height: rect.height))
      }
    case "grain": context.setFillColor(UIColor(white: 1, alpha: CGFloat(intensity * 0.5)).cgColor); for n in 0..<150 { let seed = (n * 137 + Int(offset) * 23) % 997; context.fill(CGRect(x: rect.minX + CGFloat(seed) / 997 * rect.width, y: rect.minY + CGFloat((seed * 53) % 991) / 991 * rect.height, width: 2, height: 2)) }
    case "strobe": if sin(offset * 0.7) > 0 { context.setBlendMode(.screen); context.setFillColor(UIColor(white: 1, alpha: CGFloat(intensity * 0.8)).cgColor); context.fill(rect) }
    case "vignette": let colors = [UIColor.clear.cgColor, UIColor(white: 0, alpha: CGFloat(intensity)).cgColor] as CFArray; if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1]) { context.drawRadialGradient(gradient, startCenter: CGPoint(x: rect.midX, y: rect.midY), startRadius: min(rect.width, rect.height) * 0.2, endCenter: CGPoint(x: rect.midX, y: rect.midY), endRadius: max(rect.width, rect.height) * 0.6, options: []) }
    case "duotone": context.setBlendMode(.multiply); context.setFillColor(UIColor(red: 0.26, green: 0.12, blue: 0.47, alpha: CGFloat(intensity)).cgColor); context.fill(rect); context.setBlendMode(.screen); context.setFillColor(UIColor(red: 0.2, green: 0.84, blue: 0.77, alpha: CGFloat(intensity * 0.7)).cgColor); context.fill(rect)
    case "light-leak":
      let x = rect.minX + CGFloat((offset * 7).truncatingRemainder(dividingBy: Double(rect.width * 2))) - rect.width / 2
      let colors = [UIColor(red: 1, green: 0.96, blue: 0.71, alpha: CGFloat(0.75 * intensity)).cgColor,
        UIColor(red: 1, green: 0.36, blue: 0.25, alpha: CGFloat(0.35 * intensity)).cgColor,
        UIColor(red: 1, green: 0.16, blue: 0.08, alpha: 0).cgColor] as CFArray
      if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 0.45, 1]) {
        context.setBlendMode(.screen); context.drawRadialGradient(gradient, startCenter: CGPoint(x: x, y: rect.midY), startRadius: 0,
          endCenter: CGPoint(x: x, y: rect.midY), endRadius: max(rect.width, rect.height) * 0.7, options: [])
      }
    default: break
    }
  }

  static func clip(mask: [String: Any], size: CGSize, context: CGContext) throws {
    guard let x = number(mask["x"]), let y = number(mask["y"]), let w = number(mask["width"]),
          let h = number(mask["height"]), let rotation = number(mask["rotation"]), let feather = number(mask["feather"]),
          let shape = mask["shape"] as? String else {
      throw EditorMediaFailure.result(.invalidInput, "invalid-mask")
    }
    let inverted = mask["inverted"] as? Bool == true
    let full = CGRect(x: -size.width / 2, y: -size.height / 2, width: size.width, height: size.height)
    if feather > 0 {
      guard let maskImage = try softMask(shape: shape, x: x, y: y, w: w, h: h, rotation: rotation, feather: feather,
        inverted: inverted, size: size) else { throw EditorMediaFailure.result(.invalidInput, "invalid-mask") }
      context.clip(to: full, mask: maskImage); return
    }
    var transform = CGAffineTransform(translationX: full.minX + CGFloat(x) * size.width, y: full.minY + CGFloat(y) * size.height)
      .rotated(by: CGFloat(rotation * .pi / 180))
    let rect = CGRect(x: -CGFloat(w) * size.width / 2, y: -CGFloat(h) * size.height / 2,
      width: CGFloat(w) * size.width, height: CGFloat(h) * size.height)
    let path = CGMutablePath()
    if inverted { path.addRect(CGRect(x: -size.width * 2, y: -size.height * 2, width: size.width * 4, height: size.height * 4)) }
    if shape == "circle" { path.addEllipse(in: rect, transform: transform) }
    else if shape == "rounded" { path.addPath(CGPath(roundedRect: rect, cornerWidth: min(rect.width, rect.height) * 0.15,
      cornerHeight: min(rect.width, rect.height) * 0.15, transform: &transform)) }
    else { path.addRect(rect, transform: transform) }
    context.addPath(path); context.clip(using: inverted ? .evenOdd : .winding)
  }

  /// A mask with a soft edge, made in the same direction as the video, so it needs no turn. The room around the
  /// picture keeps a shape that goes past the side from fading there, as on the website.
  private static func softMask(shape: String, x: Double, y: Double, w: Double, h: Double, rotation: Double,
                               feather: Double, inverted: Bool, size: CGSize) throws -> CGImage? {
    // With its room the mask can be much larger than the picture, so it has a limit of its own. The clip stretches it.
    let wanted = max(1, size.width.rounded()), tall = max(1, size.height.rounded()), around = CGFloat(feather) * min(wanted, tall) * 6
    let scale = CGFloat(bounded(wanted + around, tall + around, maximum: maximumPixels / 2).width) / (wanted + around).rounded(.down)
    let width = max(1, Int((wanted * min(1, scale)).rounded())), height = max(1, Int((tall * min(1, scale)).rounded()))
    let radius = feather * Double(min(width, height)), room = Int((radius * 3).rounded(.up))
    guard let alpha = CGContext(data: nil, width: width + room * 2, height: height + room * 2, bitsPerComponent: 8,
      bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
    alpha.setFillColor(gray: 1, alpha: 1)
    alpha.translateBy(x: CGFloat(room) + CGFloat(x) * CGFloat(width), y: CGFloat(room) + CGFloat(y) * CGFloat(height))
    alpha.rotate(by: CGFloat(rotation * .pi / 180))
    let rect = CGRect(x: -CGFloat(w) * CGFloat(width) / 2, y: -CGFloat(h) * CGFloat(height) / 2,
      width: CGFloat(w) * CGFloat(width), height: CGFloat(h) * CGFloat(height))
    let corner = min(rect.width, rect.height) * 0.15
    if shape == "circle" { alpha.fillEllipse(in: rect) }
    else if shape == "rounded" {
      alpha.addPath(CGPath(roundedRect: rect, cornerWidth: corner, cornerHeight: corner, transform: nil)); alpha.fillPath()
    } else { alpha.fill(rect) }
    guard let hard = alpha.makeImage(), let blur = CIFilter(name: "CIGaussianBlur") else { return nil }
    var value = CIImage(cgImage: hard)
    blur.setValue(value, forKey: kCIInputImageKey); blur.setValue(radius, forKey: kCIInputRadiusKey)
    value = (blur.outputImage ?? value).cropped(to: value.extent)
    if inverted, let invert = CIFilter(name: "CIColorInvert") {
      invert.setValue(value, forKey: kCIInputImageKey); value = invert.outputImage ?? value
    }
    let soft = try coreImage(value, from: CGRect(x: room, y: room, width: width, height: height))
    // Core Image gives a colour picture, and a clip ignores that. Read it back as plain amounts: 0 hides, 255 shows.
    var amounts = Data(count: width * height)
    guard let linear = CGColorSpace(name: CGColorSpace.linearGray), amounts.withUnsafeMutableBytes({ raw -> Bool in
      guard let gray = CGContext(data: raw.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
        space: linear, bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
      gray.draw(soft, in: CGRect(x: 0, y: 0, width: width, height: height)); return true
    }), let provider = CGDataProvider(data: amounts as CFData) else { return nil }
    return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: width,
      space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
      provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
  }
}
