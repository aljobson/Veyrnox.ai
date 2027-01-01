import AVFoundation
import CoreImage
import ExpoModulesCore
import Foundation
import UIKit

enum EditorCompositor {
  private static let queue = DispatchQueue(label: "ai.veyrnox.editor-compositor")
  private static let ci = CIContext(options: [.cacheIntermediates: false])
  /// Both are used on `queue` only.
  private static let cursors = EditorVideoCursors()
  private static var drawn = 0
  private static let idleSeconds = 5.0
  /// Every use of Core Image ends here. The native tests replace it to count the calls or to fail them.
  static var makeCoreImage: (CIImage, CGRect) -> CGImage? = { ci.createCGImage($0, from: $1) }

  static func coreImage(_ value: CIImage, from extent: CGRect) throws -> CGImage {
    guard let image = makeCoreImage(value, extent) else {
      throw EditorMediaFailure.result(.corruptMedia, "compositor-filter-failed")
    }
    return image
  }

  /// Draws a picture with its top at the top. The video is drawn from the top down, and Core Graphics
  /// puts the top row of a picture at the greatest y, so each picture is turned over in its own place.
  static func drawUpright(_ image: CGImage, in rect: CGRect, _ context: CGContext) {
    context.saveGState(); defer { context.restoreGState() }
    turnOver(rect, context)
    context.draw(image, in: rect)
  }

  /// The same for a mask, which has to stay in force after this call.
  static func clipUpright(to rect: CGRect, mask: CGImage, _ context: CGContext) {
    turnOver(rect, context); context.clip(to: rect, mask: mask); turnOver(rect, context)
  }

  private static func turnOver(_ rect: CGRect, _ context: CGContext) {
    context.translateBy(x: 0, y: rect.minY + rect.maxY); context.scaleBy(x: 1, y: -1)
  }

  private static let maximumPlanBytes = 256 * 1024
  private enum SemanticPass { case normal, base, foreground }
  private enum PaintLayer { case visual(Int, SemanticPass), text(Int) }

  static func render(_ account: String, _ project: String, _ owner: String, _ token: String,
                     _ planJSON: String, _ sources: [String: String], _ width: Int, _ height: Int,
                     _ index: Int, _ timestampUs: Int64, inMemory: Bool = false, promise: Promise) {
    queue.async {
      closeVideosWhenIdle()
      promise.resolve(autoreleasepool { mediaResult {
        let identity = try EditorMediaIdentity(account, project, owner, token)
        guard EditorExportLimits.allows(width: width, height: height),
              (0..<EditorExportLimits.frames).contains(index), (0...EditorExportLimits.microseconds).contains(timestampUs),
              planJSON.utf8.count <= maximumPlanBytes, sources.count <= 40,
              let data = planJSON.data(using: .utf8),
              let plan = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let visuals = plan["visuals"] as? [[String: Any]], visuals.count <= 40,
              let texts = plan["texts"] as? [[String: Any]], texts.count <= 150 else {
          throw EditorMediaFailure.result(.invalidInput, "invalid-compositor-plan")
        }
        let frame = try draw(plan: plan, visuals: visuals, texts: texts, sources: sources,
          identity: identity, width: width, height: height)
        let folder = EditorMediaPaths.shared.projectCache(identity)
        let file = folder.appendingPathComponent("vx-frame-\(UUID().uuidString.lowercased()).rgba")
        if inMemory { EditorFrameStore.shared.put(frame, name: file.lastPathComponent, identity: identity) }
        else {
          do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try frame.write(to: file, options: .atomic)
          } catch { try? FileManager.default.removeItem(at: file); throw EditorMediaFailure.writing(error) }
        }
        return ["ok": true, "version": 1, "uri": file.absoluteString, "index": index,
          "timestampUs": timestampUs, "byteLength": frame.count, "width": width, "height": height,
          "stride": width * 4, "pixelFormat": "rgba8", "colorSpace": "srgb"]
      } })
    }
  }

  /// An open video keeps a decoder and memory, so the files close soon after the last picture.
  private static func closeVideosWhenIdle() {
    drawn += 1
    let latest = drawn
    queue.asyncAfter(deadline: .now() + idleSeconds) { if drawn == latest { cursors.close() } }
  }

  /// A picture of a video, read on from the one before it where that is possible.
  static func videoImage(_ url: URL, at seconds: Double) -> StoredPicture? { cursors.image(url, at: seconds) }

  static func discard(_ account: String, _ project: String, _ owner: String, _ token: String,
                      _ uris: [String]) {
    guard uris.count <= 8, let identity = try? EditorMediaIdentity(account, project, owner, token) else { return }
    for uri in uris {
      EditorFrameStore.shared.remove(uri, identity: identity)
      guard let file = try? EditorMediaPaths.shared.inputURL(uri, identity: identity, cacheOnly: true),
            file.lastPathComponent.hasPrefix("vx-frame-"), file.pathExtension == "rgba" else { continue }
      try? FileManager.default.removeItem(at: file)
    }
  }

  private static func draw(plan: [String: Any], visuals: [[String: Any]], texts: [[String: Any]],
                           sources: [String: String], identity: EditorMediaIdentity,
                           width: Int, height: Int) throws -> Data {
    var output = Data(count: width * height * 4)
    try output.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) -> Void in
      guard let base = raw.baseAddress,
            let context = CGContext(data: base, width: width, height: height, bitsPerComponent: 8,
              bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else {
        throw EditorMediaFailure.result(.writeFailed, "compositor-context-failed")
      }
      context.translateBy(x: 0, y: CGFloat(height)); context.scaleBy(x: 1, y: -1)
      if plan["transparentBackground"] as? Bool != true {
        context.setFillColor(color(plan["background"] as? String ?? "#000000").cgColor)
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
      }
      for layer in subjectCompositeOrder(visuals: visuals, texts: texts) {
        switch layer {
        case let .visual(index, semantic):
          try drawVisual(visuals[index], semantic: semantic, sources: sources, identity: identity,
            in: context, width: width, height: height)
        case let .text(index):
          try drawText(texts[index], sources: sources, identity: identity, in: context, width: width, height: height)
        }
      }
    }
    return output
  }

  /// Matches the web compositor's deterministic paint list. A subject which owns opted-in
  /// overlays is painted once without its person matte, then those overlays, then once through
  /// its matte. Claimed overlays are not painted again at their ordinary layer positions.
  private static func subjectCompositeOrder(visuals: [[String: Any]], texts: [[String: Any]]) -> [PaintLayer] {
    var subjects = Set<String>()
    for visual in visuals {
      guard let clip = visual["clip"] as? [String: Any], let id = clip["id"] as? String,
            let semantic = clip["semanticMask"] as? [String: Any], semantic["category"] as? String == "person" else { continue }
      subjects.insert(id)
    }
    var visualBehind: [String: [Int]] = [:], textBehind: [String: [Int]] = [:]
    for (index, visual) in visuals.enumerated() {
      guard let clip = visual["clip"] as? [String: Any], let subject = clip["behindSubject"] as? String,
            subjects.contains(subject) else { continue }
      visualBehind[subject, default: []].append(index)
    }
    for (index, text) in texts.enumerated() {
      guard let item = text["item"] as? [String: Any], let subject = item["behindSubject"] as? String,
            subjects.contains(subject) else { continue }
      textBehind[subject, default: []].append(index)
    }
    let claimedVisuals = Set(visualBehind.values.flatMap { $0 })
    let claimedTexts = Set(textBehind.values.flatMap { $0 })
    var result: [PaintLayer] = []
    for (index, visual) in visuals.enumerated() {
      if claimedVisuals.contains(index) { continue }
      let clip = visual["clip"] as? [String: Any], id = clip?["id"] as? String
      let behindVisuals = id.flatMap { visualBehind[$0] } ?? [], behindTexts = id.flatMap { textBehind[$0] } ?? []
      if behindVisuals.isEmpty && behindTexts.isEmpty { result.append(.visual(index, .normal)); continue }
      result.append(.visual(index, .base))
      result.append(contentsOf: behindVisuals.map { .visual($0, .normal) })
      result.append(contentsOf: behindTexts.map { .text($0) })
      result.append(.visual(index, .foreground))
    }
    for index in texts.indices where !claimedTexts.contains(index) { result.append(.text(index)) }
    return result
  }

  private static func drawVisual(_ visual: [String: Any], semantic: SemanticPass,
                                 sources: [String: String], identity: EditorMediaIdentity,
                                 in context: CGContext, width: Int, height: Int) throws {
    guard let clip = visual["clip"] as? [String: Any], let mediaId = clip["mediaId"] as? String,
          let sourceTime = visual["sourceTimeSeconds"] as? Double, sourceTime.isFinite, sourceTime >= 0,
          let transform = visual["transform"] as? [String: Any], let crop = visual["crop"] as? [String: Any],
          let x = number(transform["x"]), let y = number(transform["y"]), let scale = number(transform["scale"]),
          let rotation = number(transform["rotation"]), let opacity = number(transform["opacity"]),
          let cropX = number(crop["x"]), let cropY = number(crop["y"]), let cropW = number(crop["width"]),
          let cropH = number(crop["height"]), scale > 0, opacity >= 0, opacity <= 1,
          cropX >= 0, cropY >= 0, cropW > 0, cropH > 0, cropX + cropW <= 1.000001, cropY + cropH <= 1.000001 else {
      throw EditorMediaFailure.result(.invalidInput, "invalid-compositor-layer")
    }
    let image: StoredPicture
    if let media = visual["media"] as? [String: Any], media["kind"] as? String == "graphic",
       let graphic = media["graphic"] as? [String: Any] { image = StoredPicture(try graphicImage(graphic)) }
    else {
      guard let source = sources[mediaId] else {
        throw EditorMediaFailure.result(.invalidInput, "compositor-source-unavailable")
      }
      let sourceURL = try EditorMediaPaths.shared.inputURL(source, identity: identity)
      image = try sourceImage(sourceURL, at: sourceTime)
    }
    let pixels = CGRect(x: CGFloat(cropX) * CGFloat(image.width), y: CGFloat(cropY) * CGFloat(image.height),
      width: CGFloat(cropW) * CGFloat(image.width), height: CGFloat(cropH) * CGFloat(image.height)).integral
      .intersection(CGRect(x: 0, y: 0, width: image.width, height: image.height))
    guard pixels.width >= 1, pixels.height >= 1 else {
      throw EditorMediaFailure.result(.corruptMedia, "compositor-crop-failed")
    }
    let fit = visual["fit"] as? String ?? "contain"
    let ratio = fit == "cover" ? max(CGFloat(width) / pixels.width, CGFloat(height) / pixels.height)
      : min(CGFloat(width) / pixels.width, CGFloat(height) / pixels.height)
    let size = CGSize(width: max(1, (pixels.width * ratio).rounded()), height: max(1, (pixels.height * ratio).rounded()))
    let prepared = bounded(size.width, size.height, maximum: preparedPixels(source: pixels.size, output: width * height))
    guard let scaled = resized(image, part: pixels, width: prepared.width, height: prepared.height) else {
      throw EditorMediaFailure.result(.corruptMedia, "compositor-resize-failed")
    }
    let filtered = try filtered(scaled, visual: visual, pixel: pixelSize(width, height))
    var alpha = CGFloat(opacity), tx = CGFloat(x) * CGFloat(width), ty = CGFloat(y) * CGFloat(height)
    var zoom: CGFloat = 1, spin: CGFloat = 0
    if let transition = visual["transition"] as? [String: Any] {
      alpha *= CGFloat(number(transition["alpha"]) ?? 1)
      tx += CGFloat(number(transition["slideX"]) ?? 0) * CGFloat(width)
      ty += CGFloat(number(transition["slideY"]) ?? 0) * CGFloat(height)
      zoom = CGFloat(number(transition["zoom"]) ?? 1); spin = CGFloat(number(transition["spin"]) ?? 0)
    }
    if semantic != .foreground {
      context.saveGState()
      if let reveal = visual["reveal"] as? [String: Any] { clipReveal(reveal, rect: CGRect(x: 0, y: 0, width: width, height: height), context: context) }
      try drawBackground(clip: clip, visual: visual, source: image, sources: sources, identity: identity,
        context: context, width: width, height: height, alpha: alpha)
      context.restoreGState()
    }
    context.saveGState()
    context.setAlpha(alpha); context.setBlendMode(blend(visual["blend"] as? String))
    context.translateBy(x: tx, y: ty); context.rotate(by: CGFloat((rotation + Double(spin)) * .pi / 180))
    let flipX = transform["flipX"] as? Bool == true ? -1.0 : 1.0
    let flipY = transform["flipY"] as? Bool == true ? -1.0 : 1.0
    context.scaleBy(x: CGFloat(scale) * zoom * flipX, y: CGFloat(scale) * zoom * flipY)
    let destination = CGRect(x: -size.width / 2, y: -size.height / 2, width: size.width, height: size.height)
    if let transition = visual["transition"] as? [String: Any] {
      if let wipe = transition["wipe"] as? [String: Any] { clipWipe(wipe, rect: destination, context: context) }
      if let shape = transition["shape"] as? [String: Any] { clipTransitionShape(shape, rect: destination, context: context) }
    }
    if let reveal = visual["reveal"] as? [String: Any] { clipReveal(reveal, rect: destination, context: context) }
    if let mask = visual["mask"] as? [String: Any] { try Self.clip(mask: mask, size: size, context: context) }
    if semantic != .base, let semanticMask = clip["semanticMask"] as? [String: Any] {
      if let dynamic = semanticMask["dynamic"] as? [String: Any] {
        guard let storedIdentity = dynamic["identity"] as? String, let currentIdentity = visual["semanticMaskIdentity"] as? String,
              storedIdentity == currentIdentity, let frames = dynamic["frames"] as? Int, frames == (clip["len"] as? Int),
              let offset = number(visual["offset"]), offset >= 0, offset < Double(frames) else {
          throw EditorMediaFailure.result(.invalidInput, "semantic-mask-source-changed")
        }
      } else {
        guard let storedSourceFrame = number(semanticMask["sourceFrame"]),
              let currentSourceFrame = number(visual["semanticMaskSourceFrame"]),
              abs(storedSourceFrame - currentSourceFrame) < 0.000001 else {
          throw EditorMediaFailure.result(.invalidInput, "semantic-mask-source-changed")
        }
      }
      guard let mediaId = semanticMask["mediaId"] as? String, let maskSource = sources[mediaId],
            let maskURL = try? EditorMediaPaths.shared.inputURL(maskSource, identity: identity),
            let decodedMask = try? sourceImage(maskURL, at: (semanticMask["dynamic"] as? [String: Any]).flatMap {
              guard let maskFps = number($0["fps"]), maskFps > 0 else { return nil }
              return (number(visual["offset"]) ?? 0) / maskFps
            } ?? 0),
            let mask = personMask(decodedMask, part: CGRect(x: CGFloat(cropX) * CGFloat(decodedMask.width),
              y: CGFloat(cropY) * CGFloat(decodedMask.height), width: CGFloat(cropW) * CGFloat(decodedMask.width),
              height: CGFloat(cropH) * CGFloat(decodedMask.height)).integral) else {
        throw EditorMediaFailure.result(.invalidInput, "semantic-mask-unavailable")
      }
      clipUpright(to: destination, mask: mask, context)
    }
    drawUpright(filtered, in: destination, context)
    if let effect = clip["effect"] as? [String: Any] {
      drawEffectOverlay(effect, offset: number(visual["offset"]) ?? 0, rect: destination, source: filtered, context: context)
    }
    context.restoreGState()
    if semantic != .base, let transition = visual["transition"] as? [String: Any] {
      let flash = number(transition["flash"]) ?? 0, leak = number(transition["lightLeak"]) ?? 0
      if flash > 0 { context.saveGState(); context.setBlendMode(.screen); context.setAlpha(CGFloat(min(1, flash * 0.75))); context.setFillColor(UIColor.white.cgColor); context.fill(CGRect(x: 0, y: 0, width: width, height: height)); context.restoreGState() }
      if leak > 0 { drawLightLeak(CGFloat(leak), context: context, width: width, height: height) }
    }
  }

  static func number(_ value: Any?) -> Double? {
    if let value = value as? Double, value.isFinite { return value }
    if let value = value as? NSNumber, value.doubleValue.isFinite { return value.doubleValue }
    return nil
  }
  static func color(_ value: String) -> UIColor {
    let raw = value.hasPrefix("#") ? String(value.dropFirst()) : value
    guard raw.count == 6, let rgb = Int(raw, radix: 16) else { return .black }
    return UIColor(red: CGFloat((rgb >> 16) & 255) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
      blue: CGFloat(rgb & 255) / 255, alpha: 1)
  }
  static func blend(_ value: String?) -> CGBlendMode {
    switch value { case "multiply": return .multiply; case "screen": return .screen; case "overlay": return .overlay
    case "darken": return .darken; case "lighten": return .lighten; case "difference": return .difference; default: return .normal }
  }
}
