import ExpoModulesCore
import Foundation
import ImageIO
import UIKit
import XCTest
@testable import EditorMedia

typealias Pixel = (red: Int, green: Int, blue: Int, alpha: Int)

/// One finished picture. Row 0 is the top row, as it is in the exported video.
struct Picture {
  let data: Data, width: Int, height: Int

  func pixel(_ x: Double, _ y: Double) -> Pixel {
    let column = min(width - 1, Int(x * Double(width))), row = min(height - 1, Int(y * Double(height)))
    let index = data.startIndex + (row * width + column) * 4
    return (Int(data[index]), Int(data[index + 1]), Int(data[index + 2]), Int(data[index + 3]))
  }

  /// The name of the nearest test colour, so a failed check is easy to read.
  func name(_ x: Double, _ y: Double) -> String { colourName(pixel(x, y)) }

  var corners: [String] { [name(0.2, 0.2), name(0.8, 0.2), name(0.2, 0.8), name(0.8, 0.8)] }
}

func colourName(_ pixel: Pixel) -> String {
  let known: [(String, Pixel)] = [("red", (255, 0, 0, 255)), ("green", (0, 255, 0, 255)), ("blue", (0, 0, 255, 255)),
    ("yellow", (255, 255, 0, 255)), ("cyan", (0, 255, 255, 255)), ("magenta", (255, 0, 255, 255)),
    ("white", (255, 255, 255, 255)), ("black", (0, 0, 0, 255))]
  let distance = { (value: Pixel) in abs(value.red - pixel.red) + abs(value.green - pixel.green) + abs(value.blue - pixel.blue) }
  let nearest = known.min { distance($0.1) < distance($1.1) }!
  return distance(nearest.1) <= 90 ? nearest.0 : "\(pixel.red),\(pixel.green),\(pixel.blue)"
}

/// Red and green on top, blue and yellow below: no turn or mirror of it looks the same.
func fourColours(_ x: Double, _ y: Double) -> Pixel {
  y < 0.5 ? (x < 0.5 ? (255, 0, 0, 255) : (0, 255, 0, 255)) : (x < 0.5 ? (0, 0, 255, 255) : (255, 255, 0, 255))
}
func redOverBlue(_ x: Double, _ y: Double) -> Pixel { y < 0.5 ? (255, 0, 0, 255) : (0, 0, 255, 255) }

func makeImage(_ width: Int, _ height: Int, _ colour: (Double, Double) -> Pixel) -> CGImage {
  var bytes = Data(capacity: width * height * 4)
  for row in 0..<height { for column in 0..<width {
    let value = colour((Double(column) + 0.5) / Double(width), (Double(row) + 0.5) / Double(height))
    let alpha = value.alpha
    bytes.append(contentsOf: [value.red * alpha / 255, value.green * alpha / 255, value.blue * alpha / 255, alpha].map(UInt8.init))
  } }
  return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
    space: CGColorSpace(name: CGColorSpace.sRGB)!,
    bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
    provider: CGDataProvider(data: bytes as CFData)!, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
}

/// A project folder of its own for each test, removed at the end.
class EditorMediaTestCase: XCTestCase {
  var identity: EditorMediaIdentity!
  var folder: URL { EditorMediaPaths.shared.projectCache(identity) }

  override func setUpWithError() throws {
    identity = try EditorMediaIdentity("native-tests", UUID().uuidString, "owner", "token")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  }
  override func tearDown() { try? FileManager.default.removeItem(at: folder) }

  func still(_ name: String, _ image: CGImage, properties: [CFString: Any] = [:]) throws -> String {
    let type = name.hasSuffix(".jpg") ? "public.jpeg" : "public.png", url = folder.appendingPathComponent(name)
    let destination = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, type as CFString, 1, nil))
    CGImageDestinationAddImage(destination, image, properties as CFDictionary)
    XCTAssertTrue(CGImageDestinationFinalize(destination))
    return url.absoluteString
  }

  /// The plan the app sends for one picture with nothing changed.
  func visual(_ mediaId: String = "picture", _ changes: [String: Any] = [:]) -> [String: Any] {
    var value: [String: Any] = ["clip": ["id": "clip", "mediaId": mediaId, "len": 30], "media": ["kind": "image"],
      "sourceTimeSeconds": 0, "offset": 0, "transform": transform(), "reveal": ["x": 0, "y": 0, "width": 1, "height": 1],
      "filter": filter(), "colour": ["exposure": 0, "temperature": 0, "tint": 0, "shadows": 0, "highlights": 0, "gamma": 1],
      "crop": ["x": 0, "y": 0, "width": 1, "height": 1], "fit": "contain", "blend": "source-over"]
    for (key, change) in changes {
      if key == "clip", let clip = change as? [String: Any] {
        value["clip"] = (value["clip"] as! [String: Any]).merging(clip) { $1 }
      } else { value[key] = change }
    }
    return value
  }
  func transform(_ changes: [String: Any] = [:]) -> [String: Any] {
    ["x": 0.5, "y": 0.5, "scale": 1, "rotation": 0, "opacity": 1, "flipX": false, "flipY": false].merging(changes) { $1 }
  }
  func filter(_ changes: [String: Any] = [:]) -> [String: Any] {
    ["brightness": 1, "contrast": 1, "saturate": 1, "hue": 0, "blur": 0].merging(changes) { $1 }
  }

  func answer(_ visuals: [[String: Any]], texts: [[String: Any]] = [], sources: [String: String],
              width: Int = 120, height: Int = 120, index: Int = 0, timestampUs: Int64 = 0,
              inMemory: Bool = false) throws -> [String: Any] {
    let plan = try JSONSerialization.data(withJSONObject: ["background": "#000000", "visuals": visuals, "texts": texts])
    let finished = expectation(description: "picture")
    var result: [String: Any] = [:]
    EditorCompositor.render(identity.account, identity.project, identity.owner, identity.token,
      String(data: plan, encoding: .utf8)!, sources, width, height, index, timestampUs, inMemory: inMemory,
      promise: Promise { result = $0 as? [String: Any] ?? [:]; finished.fulfill() })
    wait(for: [finished], timeout: 60)
    return result
  }

  /// The seconds this machine needs for the colour sums of every pixel, from a sample. Speed is compared with
  /// this and not with a clock, because a machine without a graphics chip is many times slower.
  func pixelByPixel(_ width: Int, _ height: Int, colour: [String: Any]) -> TimeInterval {
    let sample = makeImage(240, 160) { x, y in (Int(x * 255), Int(y * 255), 120, 255) }, started = Date()
    XCTAssertNotNil(EditorCompositor.pixelAdjusted(sample, smart: nil, colour: colour))
    return Date().timeIntervalSince(started) * Double(width * height) / Double(240 * 160)
  }

  func render(_ visuals: [[String: Any]], texts: [[String: Any]] = [], sources: [String: String],
              width: Int = 120, height: Int = 120) throws -> Picture {
    let result = try answer(visuals, texts: texts, sources: sources, width: width, height: height)
    XCTAssertEqual(result["ok"] as? Bool, true, "\(result)")
    let url = try XCTUnwrap(URL(string: try XCTUnwrap(result["uri"] as? String)))
    return Picture(data: try Data(contentsOf: url), width: width, height: height)
  }
}
