import AVFoundation
import XCTest
@testable import EditorMedia

/// A filter chosen while the video plays has to look the same in the exported file.
final class LiveLookTests: EditorMediaTestCase {
  private func video() throws -> String {
    let url = folder.appendingPathComponent("bars.mp4"), size = 128
    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: size, AVVideoHeightKey: size,
      AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]])
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
    writer.add(input)
    XCTAssertTrue(writer.startWriting()); writer.startSession(atSourceTime: .zero)
    let colours: [(UInt8, UInt8, UInt8)] = [(180, 60, 50), (60, 150, 70), (50, 80, 170), (150, 150, 150)]
    for index in 0..<8 {
      var made: CVPixelBuffer?
      CVPixelBufferCreate(nil, size, size, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &made)
      let buffer = try XCTUnwrap(made)
      CVPixelBufferLockBaseAddress(buffer, [])
      let base = CVPixelBufferGetBaseAddress(buffer)!.assumingMemoryBound(to: UInt8.self), row = CVPixelBufferGetBytesPerRow(buffer)
      for y in 0..<size { for x in 0..<size {
        let colour = colours[(y < size / 2 ? 0 : 2) + (x < size / 2 ? 0 : 1)], at = y * row + x * 4
        base[at] = colour.2; base[at + 1] = colour.1; base[at + 2] = colour.0; base[at + 3] = 255
      } }
      CVPixelBufferUnlockBaseAddress(buffer, [])
      while !input.isReadyForMoreMediaData { usleep(1_000) }
      XCTAssertTrue(adaptor.append(buffer, withPresentationTime: CMTime(value: Int64(index), timescale: 30)))
    }
    input.markAsFinished()
    let finished = expectation(description: "video")
    writer.finishWriting { finished.fulfill() }
    wait(for: [finished], timeout: 30)
    return url.absoluteString
  }

  private func exported(_ source: String, _ look: [String: Any]) throws -> Picture {
    let changes = ["media": ["kind": "video"], "fit": "cover", "sourceTimeSeconds": 3.0 / 30].merging(look) { $1 }
    let result = try answer([visual("picture", changes)], sources: ["picture": source], width: 128, height: 128, index: 3, inMemory: true)
    let uri = try XCTUnwrap(result["uri"] as? String, "\(result)"), data = try XCTUnwrap(EditorFrameStore.shared.data(uri, identity: identity))
    EditorCompositor.discard(identity.account, identity.project, identity.owner, identity.token, [uri])
    return Picture(data: data, width: 128, height: 128)
  }

  private func played(_ source: String, _ look: [String: Any]) throws -> Picture {
    let asset = AVURLAsset(url: try XCTUnwrap(URL(string: source))), ready = expectation(description: "composition")
    var composition: AVVideoComposition?
    EditorLiveLook(look).composition(for: asset) { composition = $0; ready.fulfill() }
    wait(for: [ready], timeout: 30)
    let generator = AVAssetImageGenerator(asset: asset)
    generator.videoComposition = try XCTUnwrap(composition)
    generator.requestedTimeToleranceBefore = .zero; generator.requestedTimeToleranceAfter = .zero
    let image = try generator.copyCGImage(at: CMTime(value: 3, timescale: 30), actualTime: nil)
    var data = Data(count: 128 * 128 * 4)
    data.withUnsafeMutableBytes { raw in
      let context = CGContext(data: raw.baseAddress, width: 128, height: 128, bitsPerComponent: 8, bytesPerRow: 128 * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)!
      context.draw(image, in: CGRect(x: 0, y: 0, width: 128, height: 128))
    }
    return Picture(data: data, width: 128, height: 128)
  }

  func testAPlayingFilterHasTheColoursOfTheExport() throws {
    let source = try video()
    let colour: [String: Any] = ["exposure": 0.1, "temperature": 0.25, "tint": -0.05, "shadows": 0.1, "highlights": -0.15, "gamma": 1.05]
    let looks: [(String, [String: Any])] = [("plain", ["filter": filter()]), ("mono", ["filter": filter(["saturate": 0, "contrast": 1.16])]),
      ("warm", ["filter": filter(["brightness": 1.04, "contrast": 1.1, "saturate": 1.18, "hue": 8])]), ("graded", ["filter": filter(), "colour": colour]),
      ("both", ["filter": filter(["contrast": 1.12, "saturate": 0.82]), "colour": colour])]
    for (name, look) in looks {
      let saved = try exported(source, look), live = try played(source, look)
      for (x, y) in [(0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)] {
        let a = saved.pixel(x, y), b = live.pixel(x, y), apart = max(abs(a.red - b.red), abs(a.green - b.green), abs(a.blue - b.blue))
        XCTAssertLessThanOrEqual(apart, 6, "\(name) at \(x),\(y): exported \(a), playing \(b)")
      }
    }
  }

  func testAPlayingBlurIsAsStrongAsInTheExport() throws {
    let source = try video(), look = ["filter": filter(["blur": 30])]
    let saved = try exported(source, look), live = try played(source, look)
    // On the line between two colours, just beside it, and at the edge of the picture.
    for (x, y) in [(0.5, 0.25), (0.46, 0.25), (0.55, 0.75), (0.25, 0.53), (0.02, 0.25), (0.75, 0.98)] {
      let a = saved.pixel(x, y), b = live.pixel(x, y), apart = max(abs(a.red - b.red), abs(a.green - b.green), abs(a.blue - b.blue))
      XCTAssertLessThanOrEqual(apart, 10, "at \(x),\(y): exported \(a), playing \(b)")
    }
  }

  func testTakingTheLookOffLeavesTheVideoUntouched() throws {
    let player = AVPlayer(url: try XCTUnwrap(URL(string: try video())))
    EditorLiveLook.show(["filter": filter(["saturate": 0])], on: player)
    let shown = expectation(for: NSPredicate { _, _ in player.currentItem?.videoComposition != nil }, evaluatedWith: nil)
    wait(for: [shown], timeout: 30)
    EditorLiveLook.show(nil, on: player)
    XCTAssertNil(player.currentItem?.videoComposition)
  }

  func testALookTakenOffWhileTheFileIsReadNeverComesBack() throws {
    let player = AVPlayer(url: try XCTUnwrap(URL(string: try video())))
    EditorLiveLook.show(["filter": filter(["saturate": 0])], on: player)
    EditorLiveLook.show(nil, on: player)
    let later = expectation(description: "later")
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { later.fulfill() }
    wait(for: [later], timeout: 10)
    XCTAssertNil(player.currentItem?.videoComposition)
  }
}
