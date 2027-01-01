import AVFoundation
import Foundation
import ImageIO
import UIKit

/// Reads a picture from a file, draws a shape, or changes the size of a picture.
extension EditorCompositor {
  /// A picture as it is stored, with the note that says how to turn it, as phones write it. The turn is made
  /// while the picture is drawn at its final size, so no turned copy at full size is needed.
  struct StoredPicture {
    let image: CGImage, turn: Int
    init(_ image: CGImage, turn: Int = 1) { self.image = image; self.turn = (1...8).contains(turn) ? turn : 1 }
    private var onItsSide: Bool { turn > 4 }
    var width: Int { onItsSide ? image.height : image.width }
    var height: Int { onItsSide ? image.width : image.height }
    var hasAlpha: Bool { EditorCompositor.hasAlpha(image) }

    /// The same part in the stored picture. Both count from the top left.
    func stored(_ part: CGRect) -> CGRect {
      let right = CGFloat(width) - part.maxX, bottom = CGFloat(height) - part.maxY
      switch turn {
      case 2: return CGRect(x: right, y: part.minY, width: part.width, height: part.height)
      case 3: return CGRect(x: right, y: bottom, width: part.width, height: part.height)
      case 4: return CGRect(x: part.minX, y: bottom, width: part.width, height: part.height)
      case 5: return CGRect(x: part.minY, y: part.minX, width: part.height, height: part.width)
      case 6: return CGRect(x: part.minY, y: right, width: part.height, height: part.width)
      case 7: return CGRect(x: bottom, y: right, width: part.height, height: part.width)
      case 8: return CGRect(x: bottom, y: part.minX, width: part.height, height: part.width)
      default: return part
      }
    }

    /// Puts the stored picture, drawn in a square of one by one, the right way up in that square.
    var upright: CGAffineTransform {
      switch turn {
      case 2: return CGAffineTransform(a: -1, b: 0, c: 0, d: 1, tx: 1, ty: 0)
      case 3: return CGAffineTransform(a: -1, b: 0, c: 0, d: -1, tx: 1, ty: 1)
      case 4: return CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 1)
      case 5: return CGAffineTransform(a: 0, b: -1, c: -1, d: 0, tx: 1, ty: 1)
      case 6: return CGAffineTransform(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: 1)
      case 7: return CGAffineTransform(a: 0, b: 1, c: 1, d: 0, tx: 0, ty: 0)
      case 8: return CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: 1, ty: 0)
      default: return .identity
      }
    }
  }

  /// The greatest size of one prepared picture. A normal picture stays below it; a very long and thin one is
  /// prepared smaller and then stretched to its place.
  static let maximumPixels = 8 * 1024 * 1024
  /// A 4K picture filled by a photo of another shape needs more than that, and gets it where the photo has the detail.
  static func preparedPixels(source: CGSize, output: Int) -> Int {
    max(maximumPixels, min(2 * output, Int(source.width * source.height)))
  }
  static func bounded(_ width: CGFloat, _ height: CGFloat, maximum: Int = maximumPixels) -> (width: Int, height: Int) {
    let scale = min(1, (CGFloat(maximum) / (width * height)).squareRoot(), 16_384 / max(width, height))
    return (max(1, Int((width * scale).rounded(.down))), max(1, Int((height * scale).rounded(.down))))
  }

  static func sourceImage(_ url: URL, at seconds: Double) throws -> StoredPicture {
    let ext = url.pathExtension.lowercased()
    if ["jpg", "jpeg", "png", "webp", "gif", "heic", "heif"].contains(ext),
       let source = CGImageSourceCreateWithURL(url as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) {
      let notes = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
      return StoredPicture(image, turn: Int(number(notes?[kCGImagePropertyOrientation]) ?? 1))
    }
    if let picture = videoImage(url, at: seconds) { return picture }
    let asset = AVURLAsset(url: url), tolerance = CMTime(value: 1, timescale: 600)
    let generator = AVAssetImageGenerator(asset: asset); generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = tolerance; generator.requestedTimeToleranceAfter = tolerance
    do { return StoredPicture(try generator.copyCGImage(at: pictureTime(seconds, in: asset, tolerance: tolerance), actualTime: nil)) }
    catch { throw EditorMediaFailure.result(.corruptMedia, "compositor-decode-failed", (error as NSError).code) }
  }

  /// The sound can start before the first picture or go on after the last one. Such a time gets the nearest picture.
  private static func pictureTime(_ seconds: Double, in asset: AVAsset, tolerance: CMTime) -> CMTime {
    let time = CMTime(seconds: seconds, preferredTimescale: 600_000)
    let parts = asset.tracks(withMediaType: .video).first?.segments.filter { !$0.isEmpty } ?? []
    guard let first = parts.first?.timeMapping.target.start, let end = parts.last?.timeMapping.target.end else { return time }
    return CMTimeMaximum(first, CMTimeMinimum(time, CMTimeSubtract(end, tolerance)))
  }

  static func graphicImage(_ graphic: [String: Any]) throws -> CGImage {
    guard let shape = graphic["shape"] as? String, let rawColor = graphic["color"] as? String else {
      throw EditorMediaFailure.result(.invalidInput, "invalid-graphic")
    }
    var bytes = Data(count: 512 * 512 * 4)
    let result = bytes.withUnsafeMutableBytes { raw -> CGImage? in
      guard let base = raw.baseAddress, let context = CGContext(data: base, width: 512, height: 512, bitsPerComponent: 8,
        bytesPerRow: 2048, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return nil }
      // The points below count from the top, as on the website.
      context.translateBy(x: 0, y: 512); context.scaleBy(x: 1, y: -1)
      context.setFillColor(color(rawColor).cgColor); context.setStrokeColor(color(rawColor).cgColor)
      context.setLineWidth(40); context.setLineCap(.round); context.setLineJoin(.round); context.beginPath()
      switch shape {
      case "circle": context.addEllipse(in: CGRect(x: 36, y: 36, width: 440, height: 440))
      case "rectangle": context.addPath(CGPath(roundedRect: CGRect(x: 32, y: 96, width: 448, height: 320), cornerWidth: 24, cornerHeight: 24, transform: nil))
      case "triangle": addPoints([(256,32),(480,480),(32,480)], context)
      case "arrow": addPoints([(32,192),(304,192),(304,64),(480,256),(304,448),(304,320),(32,320)], context)
      case "heart": context.move(to: CGPoint(x: 256, y: 448)); context.addCurve(to: CGPoint(x: 32, y: 156), control1: CGPoint(x: 200, y: 400), control2: CGPoint(x: 32, y: 270)); context.addCurve(to: CGPoint(x: 256, y: 132), control1: CGPoint(x: 32, y: 36), control2: CGPoint(x: 192, y: 12)); context.addCurve(to: CGPoint(x: 480, y: 156), control1: CGPoint(x: 320, y: 12), control2: CGPoint(x: 480, y: 36)); context.addCurve(to: CGPoint(x: 256, y: 448), control1: CGPoint(x: 480, y: 270), control2: CGPoint(x: 312, y: 400))
      case "speech-bubble": context.addPath(CGPath(roundedRect: CGRect(x: 32, y: 56, width: 448, height: 336), cornerWidth: 48, cornerHeight: 48, transform: nil)); addPoints([(112,376),(88,476),(224,376)], context)
      case "checkmark": addPoints([(40,248),(112,176),(216,280),(400,96),(472,168),(216,424)], context)
      case "diamond", "hexagon": polygon(shape == "diamond" ? 4 : 6, inner: nil, context)
      case "star": polygon(10, inner: 100, context)
      case "line": context.addPath(CGPath(roundedRect: CGRect(x: 48, y: 236, width: 416, height: 40), cornerWidth: 20, cornerHeight: 20, transform: nil))
      case "underline": context.addPath(CGPath(roundedRect: CGRect(x: 80, y: 360, width: 352, height: 24), cornerWidth: 20, cornerHeight: 20, transform: nil))
      case "ring": context.addEllipse(in: CGRect(x: 66, y: 66, width: 380, height: 380)); context.strokePath(); return context.makeImage()
      case "cross": addPoints([(216,48),(296,48),(296,216),(464,216),(464,296),(296,296),(296,464),(216,464),(216,296),(48,296),(48,216),(216,216)], context)
      case "lightning": addPoints([(292,24),(100,292),(228,292),(184,488),(412,212),(276,212)], context)
      case "burst": polygon(24, inner: 125, context)
      case "sparkle": polygon(8, inner: 65, context)
      case "bracket": addPoints([(192,48),(96,48),(96,464),(192,464)], context); addPoints([(320,48),(416,48),(416,464),(320,464)], context); context.strokePath(); return context.makeImage()
      case "play": addPoints([(128,64),(448,256),(128,448)], context)
      case "location": context.move(to: CGPoint(x: 256, y: 480)); context.addCurve(to: CGPoint(x: 96, y: 192), control1: CGPoint(x: 220, y: 416), control2: CGPoint(x: 96, y: 304)); context.addCurve(to: CGPoint(x: 256, y: 32), control1: CGPoint(x: 96, y: 80), control2: CGPoint(x: 168, y: 32)); context.addCurve(to: CGPoint(x: 416, y: 192), control1: CGPoint(x: 344, y: 32), control2: CGPoint(x: 416, y: 80)); context.addCurve(to: CGPoint(x: 256, y: 480), control1: CGPoint(x: 416, y: 304), control2: CGPoint(x: 292, y: 416)); context.move(to: CGPoint(x: 256, y: 248)); context.addEllipse(in: CGRect(x: 192, y: 120, width: 128, height: 128))
      default: return nil
      }
      context.closePath(); context.fillPath(); return context.makeImage()
    }
    guard let result else { throw EditorMediaFailure.result(.invalidInput, "invalid-graphic") }
    return result
  }

  private static func addPoints(_ points: [(CGFloat, CGFloat)], _ context: CGContext) {
    for (index, point) in points.enumerated() {
      if index == 0 { context.move(to: CGPoint(x: point.0, y: point.1)) }
      else { context.addLine(to: CGPoint(x: point.0, y: point.1)) }
    }
  }

  private static func polygon(_ count: Int, inner: CGFloat?, _ context: CGContext) {
    for index in 0..<count {
      let angle = CGFloat(index) * .pi * 2 / CGFloat(count) - .pi / 2
      let radius: CGFloat = index % 2 == 0 ? 220 : inner ?? 220
      let point = CGPoint(x: 256 + cos(angle) * radius, y: 256 + sin(angle) * radius)
      if index == 0 { context.move(to: point) } else { context.addLine(to: point) }
    }
  }

  /// One part of a picture, counted from its top left, the right way up and at the size asked for.
  static func resized(_ picture: StoredPicture, part: CGRect, width: Int, height: Int) -> CGImage? {
    guard let image = picture.image.cropping(to: picture.stored(part)) else { return nil }
    var bytes = Data(count: width * height * 4)
    return bytes.withUnsafeMutableBytes { raw -> CGImage? in
      guard let base = raw.baseAddress, let context = CGContext(data: base, width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return nil }
      context.interpolationQuality = .high
      if picture.turn == 1 { context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height)) }
      else {
        context.scaleBy(x: CGFloat(width), y: CGFloat(height)); context.concatenate(picture.upright)
        context.draw(image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
      }
      return context.makeImage()
    }
  }

  static func hasAlpha(_ image: CGImage) -> Bool {
    [.alphaOnly, .first, .last, .premultipliedFirst, .premultipliedLast].contains(image.alphaInfo)
  }

  /// The chosen part of a person mask, at its own size up to the limit.
  static func personMask(_ picture: StoredPicture, part: CGRect) -> CGImage? {
    let inside = part.intersection(CGRect(x: 0, y: 0, width: picture.width, height: picture.height))
    guard inside.width >= 1, inside.height >= 1 else { return nil }
    let size = bounded(inside.width, inside.height, maximum: maximumPixels / 2)
    return resized(picture, part: inside, width: size.width, height: size.height)
      .flatMap { grayMask($0, hasAlpha: picture.hasAlpha) }
  }

  /** Core Graphics clip masks are one-channel grayscale images: 0 hides, 255 reveals. */
  static func grayMask(_ image: CGImage, hasAlpha given: Bool? = nil) -> CGImage? {
    let width = image.width, height = image.height, hasAlpha = given ?? Self.hasAlpha(image)
    var source = Data(count: width * height * 4), output = Data(count: width * height)
    guard source.withUnsafeMutableBytes({ raw -> Bool in
      guard let context = CGContext(data: raw.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return false }
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height)); return true
    }) else { return nil }
    output.withUnsafeMutableBytes { targetRaw in source.withUnsafeBytes { sourceRaw in
      let target = targetRaw.bindMemory(to: UInt8.self), pixels = sourceRaw.bindMemory(to: UInt8.self)
      for index in 0..<target.count {
        let sourceIndex = index * 4
        target[index] = EditorSemanticMaskContract.confidence(red: pixels[sourceIndex], green: pixels[sourceIndex + 1],
          blue: pixels[sourceIndex + 2], alpha: pixels[sourceIndex + 3], hasAlpha: hasAlpha)
      }
    } }
    guard let provider = CGDataProvider(data: output as CFData) else { return nil }
    return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: width,
      space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
      provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
  }
}
