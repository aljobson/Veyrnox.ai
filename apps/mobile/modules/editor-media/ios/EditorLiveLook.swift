import AVFoundation
import CoreImage
import Foundation

/// Draws a clip's filter and colour on the video while it plays, with the same steps as the export.
/// The look is read for every picture, so a slider or a keyframe changes it without a new composition.
final class EditorLiveLook: @unchecked Sendable {
  private static let looks = NSMapTable<AVPlayerItem, EditorLiveLook>.weakToStrongObjects()

  private let lock = NSLock()
  private var look: [String: Any]
  private let keepsTable: Bool
  private static let stillSize: CGFloat = 320

  init(_ look: [String: Any], keepsTable: Bool = true) { self.look = look; self.keepsTable = keepsTable }

  private var current: [String: Any] {
    get { lock.lock(); defer { lock.unlock() }; return look }
    set { lock.lock(); look = newValue; lock.unlock() }
  }

  /// Call on the main thread. Without a look the video plays untouched, as fast as before.
  static func show(_ look: [String: Any]?, on player: AVPlayer) {
    guard let item = player.currentItem else { return }
    guard let look else {
      if looks.object(forKey: item) != nil { looks.removeObject(forKey: item); item.videoComposition = nil }
      return
    }
    if let shown = looks.object(forKey: item) {
      shown.current = look
      // A paused video keeps its last picture until its composition is set again.
      if player.rate == 0, let composition = item.videoComposition?.mutableCopy() as? AVVideoComposition { item.videoComposition = composition }
      return
    }
    let live = EditorLiveLook(look)
    looks.setObject(live, forKey: item)
    live.composition(for: item.asset) { [weak item] composition in
      DispatchQueue.main.async {
        // The look can be taken off, or put on again, while the file is still being read.
        guard let item, looks.object(forKey: item) === live else { return }
        guard let composition else { looks.removeObject(forKey: item); return }
        item.videoComposition = composition
      }
    }
  }

  func composition(for asset: AVAsset, done: @escaping (AVVideoComposition?) -> Void) {
    AVMutableVideoComposition.videoComposition(with: asset, applyingCIFiltersWithHandler: { request in
      request.finish(with: self.picture(request.sourceImage), context: nil)
    }, completionHandler: { composition, _ in
      // The export is drawn in standard range, so an HDR recording has to play in it too.
      composition?.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
      composition?.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
      composition?.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
      done(composition)
    })
  }

  /// One still with each look, for the filter cards. The looks share one small copy of the picture, so a row of cards stays cheap.
  static func stills(_ image: CGImage, looks: [[String: Any]]) -> [CGImage?] {
    let scale = min(1, stillSize / CGFloat(max(image.width, image.height)))
    let whole = CIImage(cgImage: image).transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    guard let small = try? EditorCompositor.coreImage(whole, from: whole.extent.integral) else { return looks.map { _ in nil } }
    let source = CIImage(cgImage: small)
    return looks.map { look in try? EditorCompositor.coreImage(EditorLiveLook(look, keepsTable: false).picture(source), from: source.extent) }
  }

  /// A look that cannot be drawn leaves the picture as it was: playback never stops for a colour.
  private func picture(_ source: CIImage) -> CIImage {
    let look = current
    let graded = (try? EditorCompositor.graded(source, colour: look["colour"] as? [String: Any], keepsTable: keepsTable)) ?? source
    guard let filter = look["filter"] as? [String: Any] else { return graded }
    let toned = EditorCompositor.toned(graded, filter: filter)
    let blur = min(30, EditorCompositor.number(filter["blur"]) ?? 0)
    guard blur > 0 else { return toned.cropped(to: source.extent) }
    // The export blurs at its own size, with edges that fade out, so the blur follows the size of this picture.
    let pixel = EditorCompositor.pixelSize(Int(source.extent.width), Int(source.extent.height))
    return toned.applyingGaussianBlur(sigma: blur * pixel).cropped(to: source.extent)
  }
}
