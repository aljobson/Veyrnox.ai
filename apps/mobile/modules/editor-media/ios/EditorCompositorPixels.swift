import CoreImage
import Foundation
import UIKit

/// Colour, effects and Smart Picture for one picture.
extension EditorCompositor {
  /// Blur, glow and pixelate are measured in the pixels of a 720p picture, so a video looks the same in every size.
  static func pixelSize(_ width: Int, _ height: Int) -> Double { Double(min(width, height)) / 720 }

  static func filtered(_ image: CGImage, visual: [String: Any], pixel: Double) throws -> CGImage {
    let picture = pixelAdjusted(image, smart: (visual["clip"] as? [String: Any])?["smartPicture"] as? [String: Any], colour: nil) ?? image
    let processed = try colourGraded(picture, colour: visual["colour"] as? [String: Any])
    let special = try compositedEffect(processed, visual: visual, pixel: pixel)
    if !needsCoreImage(visual) { return special }
    var value = CIImage(cgImage: special)
    if let raw = visual["filter"] as? [String: Any] {
      value = toned(value, filter: raw)
      let transitionBlur = (visual["transition"] as? [String: Any]).flatMap { number($0["blur"]) } ?? 0
      let blur = (number(raw["blur"]) ?? 0) + transitionBlur
      if blur > 0 { let filter = CIFilter(name: "CIGaussianBlur")!; filter.setValue(value, forKey: kCIInputImageKey); filter.setValue(min(30, blur) * pixel, forKey: kCIInputRadiusKey); value = (filter.outputImage ?? value).cropped(to: CIImage(cgImage: image).extent) }
    }
    if let effect = (visual["clip"] as? [String: Any])?["effect"] as? [String: Any],
       let type = effect["type"] as? String, let intensity = number(effect["intensity"]), intensity > 0 {
      let filter: CIFilter?
      switch type {
      case "mono": filter = CIFilter(name: "CIColorMonochrome", parameters: [kCIInputColorKey: CIColor(red: 0.5, green: 0.5, blue: 0.5), kCIInputIntensityKey: intensity])
      case "sepia", "old-film": filter = CIFilter(name: "CISepiaTone", parameters: [kCIInputIntensityKey: type == "old-film" ? 0.25 + 0.65 * intensity : intensity])
      case "posterize": filter = CIFilter(name: "CIColorPosterize", parameters: ["inputLevels": max(2, (8 - intensity * 5).rounded())])
      case "pixelate": filter = CIFilter(name: "CIPixellate", parameters: [kCIInputScaleKey: max(1, intensity * 30 * pixel)])
      case "pulse": let gain = 1 + (0.5 + 0.5 * sin((number(visual["offset"]) ?? 0) * 0.18)) * intensity * 0.75; filter = CIFilter(name: "CIColorMatrix", parameters: ["inputRVector": CIVector(x: gain, y: 0, z: 0, w: 0), "inputGVector": CIVector(x: 0, y: gain, z: 0, w: 0), "inputBVector": CIVector(x: 0, y: 0, z: gain, w: 0)])
      default: filter = nil
      }
      if let filter { filter.setValue(value, forKey: kCIInputImageKey); value = filter.outputImage ?? value }
      if type == "old-film" { let controls = CIFilter(name: "CIColorControls")!; controls.setValue(value, forKey: kCIInputImageKey); controls.setValue(1 + 0.18 * intensity, forKey: kCIInputContrastKey); controls.setValue(-0.05 + sin((number(visual["offset"]) ?? 0) * 0.7) * 0.04 * intensity, forKey: kCIInputBrightnessKey); value = controls.outputImage ?? value }
    }
    return try coreImage(value, from: value.extent)
  }

  /// Brightness, contrast, saturation and hue. Playback and export both draw through here, so they match.
  static func toned(_ image: CIImage, filter raw: [String: Any]) -> CIImage {
    var value = image
    let brightness = number(raw["brightness"]) ?? 1
    if brightness != 1 {
      let matrix = CIFilter(name: "CIColorMatrix")!; matrix.setValue(value, forKey: kCIInputImageKey)
      matrix.setValue(CIVector(x: brightness, y: 0, z: 0, w: 0), forKey: "inputRVector")
      matrix.setValue(CIVector(x: 0, y: brightness, z: 0, w: 0), forKey: "inputGVector")
      matrix.setValue(CIVector(x: 0, y: 0, z: brightness, w: 0), forKey: "inputBVector")
      value = matrix.outputImage ?? value
    }
    let control = CIFilter(name: "CIColorControls")!; control.setValue(value, forKey: kCIInputImageKey)
    control.setValue(0, forKey: kCIInputBrightnessKey)
    control.setValue(number(raw["contrast"]) ?? 1, forKey: kCIInputContrastKey)
    control.setValue(number(raw["saturate"]) ?? 1, forKey: kCIInputSaturationKey)
    value = control.outputImage ?? value
    let hue = number(raw["hue"]) ?? 0
    if hue != 0 { let filter = CIFilter(name: "CIHueAdjust")!; filter.setValue(value, forKey: kCIInputImageKey); filter.setValue(hue * .pi / 180, forKey: kCIInputAngleKey); value = filter.outputImage ?? value }
    return value
  }

  /// False for a clip without a filter, blur or effect. Its picture is then used as it is, which saves
  /// most of the time of a frame. The app always sends the filter, so the values count, not its presence.
  private static func needsCoreImage(_ visual: [String: Any]) -> Bool {
    if let effect = (visual["clip"] as? [String: Any])?["effect"] as? [String: Any], let type = effect["type"] as? String,
       (number(effect["intensity"]) ?? 0) > 0, ["mono", "sepia", "old-film", "posterize", "pixelate", "pulse"].contains(type) { return true }
    guard let filter = visual["filter"] as? [String: Any] else { return false }
    let blur = (number(filter["blur"]) ?? 0) + ((visual["transition"] as? [String: Any]).flatMap { number($0["blur"]) } ?? 0)
    return blur > 0 || (number(filter["hue"]) ?? 0) != 0
      || ["brightness", "contrast", "saturate"].contains { (number(filter[$0]) ?? 1) != 1 }
  }

  private static func compositedEffect(_ image: CGImage, visual: [String: Any], pixel: Double) throws -> CGImage {
    guard let effect = (visual["clip"] as? [String: Any])?["effect"] as? [String: Any], let type = effect["type"] as? String,
          let intensity = number(effect["intensity"]), intensity > 0, ["mirror", "tiles", "soft-glow", "chromatic"].contains(type) else { return image }
    let width = image.width, height = image.height, extent = CGRect(x: 0, y: 0, width: width, height: height)
    if type == "soft-glow" || type == "chromatic" {
      let base = CIImage(cgImage: image), overlay: CIImage
      if type == "soft-glow" {
        let blur = CIFilter(name: "CIGaussianBlur")!; blur.setValue(base, forKey: kCIInputImageKey); blur.setValue((2 + intensity * 10) * pixel, forKey: kCIInputRadiusKey)
        let bright = CIFilter(name: "CIColorControls")!; bright.setValue(blur.outputImage ?? base, forKey: kCIInputImageKey); bright.setValue(intensity * 0.4, forKey: kCIInputBrightnessKey); overlay = (bright.outputImage ?? base).cropped(to: base.extent)
      } else {
        let shift = max(1, CGFloat(width) * CGFloat(intensity) * 0.025), left = base.transformed(by: CGAffineTransform(translationX: -shift, y: 0)), right = base.transformed(by: CGAffineTransform(translationX: shift, y: 0))
        let screen = CIFilter(name: "CIScreenBlendMode")!; screen.setValue(left, forKey: kCIInputImageKey); screen.setValue(right, forKey: kCIInputBackgroundImageKey); overlay = (screen.outputImage ?? base).cropped(to: base.extent)
      }
      let alpha = CIFilter(name: "CIColorMatrix")!; alpha.setValue(overlay, forKey: kCIInputImageKey); alpha.setValue(CIVector(x: 0, y: 0, z: 0, w: type == "soft-glow" ? 0.45 + intensity * 0.3 : 0.38 * intensity), forKey: "inputAVector")
      let screen = CIFilter(name: "CIScreenBlendMode")!; screen.setValue(alpha.outputImage ?? overlay, forKey: kCIInputImageKey); screen.setValue(base, forKey: kCIInputBackgroundImageKey)
      return try coreImage((screen.outputImage ?? base).cropped(to: base.extent), from: base.extent)
    }
    var bytes = Data(count: width * height * 4)
    let result = bytes.withUnsafeMutableBytes { raw -> CGImage? in
      guard let base = raw.baseAddress, let context = CGContext(data: base, width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return nil }
      if type == "mirror" {
        context.saveGState(); context.clip(to: CGRect(x: 0, y: 0, width: CGFloat(width)/2, height: CGFloat(height))); context.draw(image, in: extent); context.restoreGState()
        context.saveGState(); context.clip(to: CGRect(x: CGFloat(width)/2, y: 0, width: CGFloat(width)/2, height: CGFloat(height))); context.translateBy(x: CGFloat(width), y: 0); context.scaleBy(x: -1, y: 1); context.draw(image, in: extent); context.restoreGState()
      } else {
        let count = intensity > 0.65 ? 4 : intensity > 0.3 ? 3 : 2, tileW = CGFloat(width) / CGFloat(count), tileH = CGFloat(height) / CGFloat(count)
        let drift = sin((number(visual["offset"]) ?? 0) * 0.12) * Double(tileW) * 0.15 * intensity
        for y in 0..<count { for x in 0..<count { let tile = CGRect(x: CGFloat(x)*tileW, y: CGFloat(y)*tileH, width: tileW, height: tileH)
          context.saveGState(); context.clip(to: tile); context.draw(image, in: tile.offsetBy(dx: CGFloat(drift) * ((count - 1 - y) % 2 == 0 ? -1 : 1), dy: 0)); context.restoreGState() } }
      }
      return context.makeImage()
    }
    guard let result else { throw EditorMediaFailure.result(.writeFailed, "compositor-context-failed") }
    return result
  }

  /// True when the colour settings change nothing. The same rule as `neutralColour` on the website.
  static func neutralColour(_ colour: [String: Any]?) -> Bool {
    guard let colour else { return true }
    guard ["exposure", "temperature", "tint", "shadows", "highlights"].allSatisfy({ (number(colour[$0]) ?? 0) == 0 }),
          (number(colour["gamma"]) ?? 1) == 1 else { return false }
    let hsl = (colour["hsl"] as? [String: [String: Any]] ?? [:]).values
    let curves = (colour["curves"] as? [String: [[String: Any]]] ?? [:]).values
    return hsl.allSatisfy { $0.values.allSatisfy { (number($0) ?? 0) == 0 } }
      && curves.allSatisfy { $0.allSatisfy { number($0["x"]) == number($0["y"]) } }
  }

  private static let cubeSize = 33
  private static let cubes: NSCache<NSDictionary, NSData> = { let cache = NSCache<NSDictionary, NSData>(); cache.countLimit = 8; return cache }()

  /// The same sums as `pixelAdjusted`, worked out once for a grid of colours and looked up for each picture.
  /// Doing them for every pixel took about two seconds for one 1080p frame, so an export took hours.
  private static func colourGraded(_ image: CGImage, colour: [String: Any]?) throws -> CGImage {
    guard !neutralColour(colour) else { return image }
    let value = CIImage(cgImage: image)
    return try coreImage(graded(value, colour: colour), from: value.extent)
  }

  /// A row of filter cards does not keep its tables, or it would push out the one the playing video uses.
  static func graded(_ value: CIImage, colour: [String: Any]?, keepsTable: Bool = true) throws -> CIImage {
    guard let colour, !neutralColour(colour) else { return value }
    let key = colour as NSDictionary, stored = cubes.object(forKey: key)
    guard let data = stored ?? colourCube(colour), let space = CGColorSpace(name: CGColorSpace.sRGB),
          let filter = CIFilter(name: "CIColorCubeWithColorSpace") else {
      throw EditorMediaFailure.result(.corruptMedia, "compositor-filter-failed")
    }
    if stored == nil, keepsTable { cubes.setObject(data, forKey: key) }
    filter.setValue(value, forKey: kCIInputImageKey); filter.setValue(cubeSize, forKey: "inputCubeDimension")
    filter.setValue(data, forKey: "inputCubeData"); filter.setValue(space, forKey: "inputColorSpace")
    return filter.outputImage ?? value
  }

  private static func colourCube(_ colour: [String: Any]) -> NSData? {
    let size = cubeSize, last = Double(size - 1), width = size * size
    let step = (0..<size).map { UInt8((Double($0) * 255 / last).rounded()) }
    var grid = Data(capacity: width * size * 4)
    for blue in step { for green in step { for red in step { grid.append(contentsOf: [red, green, blue, 255]) } } }
    let info = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
    guard let space = CGColorSpace(name: CGColorSpace.sRGB), let provider = CGDataProvider(data: grid as CFData),
          let image = CGImage(width: width, height: size, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space,
            bitmapInfo: info, provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent),
          let graded = pixelAdjusted(image, smart: nil, colour: colour)?.dataProvider?.data as Data?, graded.count == grid.count else { return nil }
    return graded.map { Float($0) / 255 }.withUnsafeBufferPointer { Data(buffer: $0) } as NSData
  }

  private static func pixelAdjusted(_ image: CGImage, smart: [String: Any]?, colour: [String: Any]?) -> CGImage? {
    let denoise = number(smart?["denoise"]) ?? 0, keyEnabled = smart?["keyEnabled"] as? Bool == true
    let light = number(smart?["light"]) ?? 0
    guard denoise != 0 || keyEnabled || light != 0 || colour != nil else { return image }
    let width = image.width, height = image.height
    var bytes = Data(count: width * height * 4)
    guard bytes.withUnsafeMutableBytes({ raw in
      guard let base = raw.baseAddress, let context = CGContext(data: base, width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return false }
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height)); return true
    }) else { return nil }
    bytes.withUnsafeMutableBytes { raw in
      let data = raw.bindMemory(to: UInt8.self)
      for index in stride(from: 0, to: data.count, by: 4) where data[index + 3] > 0 && data[index + 3] < 255 {
        let alpha = Double(data[index + 3]) / 255
        for channel in 0..<3 { data[index + channel] = UInt8(max(0, min(255, (Double(data[index + channel]) / alpha).rounded()))) }
      }
      denoisePixels(data, width: width, height: height, amount: denoise)
    }
    let key = colorBytes(smart?["keyColor"] as? String ?? "#00ff00"), dominant = key.enumerated().max(by: { $0.element < $1.element })?.offset ?? 1
    let others = [0, 1, 2].filter { $0 != dominant }, keyChroma = chroma(Double(key[0]), Double(key[1]), Double(key[2]))
    let tolerance = number(smart?["keyTolerance"]) ?? 0.12, keyFeather = number(smart?["keyFeather"]) ?? 0.1
    let despill = number(smart?["despill"]) ?? 0.5, lightX = number(smart?["lightX"]) ?? 0.5
    let lightY = number(smart?["lightY"]) ?? 0.5, lightRadius = number(smart?["lightRadius"]) ?? 0.6
    let exposure = number(colour?["exposure"]) ?? 0, temperature = number(colour?["temperature"]) ?? 0
    let tint = number(colour?["tint"]) ?? 0, shadows = number(colour?["shadows"]) ?? 0
    let highlights = number(colour?["highlights"]) ?? 0, gamma = 1 / (number(colour?["gamma"]) ?? 1)
    let balance = [1 + temperature * 0.2 + tint * 0.05, 1 - tint * 0.15, 1 - temperature * 0.2 + tint * 0.05]
    let hsl = colour?["hsl"] as? [String: [String: Any]] ?? [:], curves = colour?["curves"] as? [String: [[String: Any]]] ?? [:]
    let channels = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "magenta"], centres = [0.0, 30, 60, 120, 180, 240, 270, 300]
    let tables = ["red", "green", "blue"].map { channel in (0..<256).map { value -> UInt8 in
      let master = curve(curves["master"], Double(value) / 255), result = curve(curves[channel], master)
      return UInt8(max(0, min(255, Int((result * 255).rounded()))))
    } }
    bytes.withUnsafeMutableBytes { raw in
      let data = raw.bindMemory(to: UInt8.self)
      for y in 0..<height { for x in 0..<width { let index = (y * width + x) * 4
        if keyEnabled { let uv = chroma(Double(data[index]), Double(data[index + 1]), Double(data[index + 2]))
          let distance = hypot(uv.0 - keyChroma.0, uv.1 - keyChroma.1) / 180, alpha = max(0, min(1, (distance - tolerance) / keyFeather)), p = alpha * alpha * (3 - 2 * alpha)
          data[index + 3] = UInt8((Double(data[index + 3]) * p).rounded())
          if p < 1 { let neutral = max(data[index + others[0]], data[index + others[1]])
            let spill = max(0, Double(data[index + dominant]) - Double(neutral)) * (1 - p) * despill
            data[index + dominant] = UInt8(max(0, Double(data[index + dominant]) - spill).rounded()) }
        }
        if light != 0 { let distance = hypot(Double(x) / Double(width) - lightX, Double(y) / Double(height) - lightY)
          let gain = pow(2, light * exp(-distance * distance / (2 * lightRadius * lightRadius)))
          for channel in 0..<3 { data[index + channel] = UInt8(max(0, min(255, (Double(data[index + channel]) * gain).rounded()))) }
        }
        guard colour != nil else { continue }
        var rgb = (0..<3).map { max(0, min(1, Double(data[index + $0]) * pow(2, exposure) / 255 * balance[$0])) }
        let luma = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
        let shift = shadows * pow(1 - luma, 2) * 0.35 + highlights * luma * luma * 0.35
        rgb = rgb.map { pow(max(0, min(1, $0 + shift)), gamma) }
        var hsla = rgbHsl(rgb[0], rgb[1], rgb[2]), dh = 0.0, ds = 0.0, dl = 0.0, weights = 0.0
        for k in channels.indices { let delta = (hsla.0 - centres[k] + 540).truncatingRemainder(dividingBy: 360) - 180
          let previous = centres[(k + centres.count - 1) % centres.count], next = centres[(k + 1) % centres.count]
          let span = delta < 0 ? (centres[k] - previous + 360).truncatingRemainder(dividingBy: 360) : (next - centres[k] + 360).truncatingRemainder(dividingBy: 360)
          let weight = max(0, 1 - abs(delta) / span), setting = hsl[channels[k]] ?? [:]; if weight == 0 { continue }
          weights += weight; dh += (number(setting["hue"]) ?? 0) * weight; ds += (number(setting["saturation"]) ?? 0) * weight; dl += (number(setting["luminance"]) ?? 0) * weight
        }
        if weights > 0 { hsla.0 = (hsla.0 + dh / weights * hsla.1 + 360).truncatingRemainder(dividingBy: 360); hsla.1 = max(0, min(1, hsla.1 * (1 + ds / weights))); hsla.2 = max(0, min(1, hsla.2 + dl / weights * hsla.1 * 0.5)); rgb = hslRgb(hsla.0, hsla.1, hsla.2) }
        for channel in 0..<3 { data[index + channel] = tables[channel][max(0, min(255, Int((rgb[channel] * 255).rounded())))] }
      } }
      for index in stride(from: 0, to: data.count, by: 4) where data[index + 3] < 255 {
        let alpha = Double(data[index + 3]) / 255
        for channel in 0..<3 { data[index + channel] = UInt8((Double(data[index + channel]) * alpha).rounded()) }
      }
    }
    guard let provider = CGDataProvider(data: bytes as CFData) else { return nil }
    return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
      provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
  }

  /** Two-pass three-tap bilateral filter matching editorSmartPicture.mjs. */
  private static func denoisePixels(_ data: UnsafeMutableBufferPointer<UInt8>, width: Int, height: Int, amount: Double) {
    guard amount > 0 else { return }
    let original = Array(data), sigma = 10 + amount * 35
    let table = (0..<256).map { exp(-Double($0 * $0) / (2 * sigma * sigma)) }
    var scratch = original, output = original
    for vertical in [false, true] {
      let input = vertical ? scratch : original
      for y in 0..<height { for x in 0..<width { let index = (y * width + x) * 4
        for channel in 0..<3 { var sum = Double(input[index + channel]), weight = 1.0
          for shift in [-1, 1] {
            let xx = vertical ? x : max(0, min(width - 1, x + shift)), yy = vertical ? max(0, min(height - 1, y + shift)) : y
            let neighbour = (yy * width + xx) * 4
            if input[neighbour + 3] == 0 { continue }
            let w = 0.8 * table[abs(Int(input[index + channel]) - Int(input[neighbour + channel]))]
            sum += Double(input[neighbour + channel]) * w; weight += w
          }
          let value = UInt8(max(0, min(255, Int((sum / weight).rounded()))))
          if vertical { output[index + channel] = value } else { scratch[index + channel] = value }
        }
        if vertical { output[index + 3] = input[index + 3] } else { scratch[index + 3] = input[index + 3] }
      } }
    }
    for index in stride(from: 0, to: data.count, by: 4) { for channel in 0..<3 {
      data[index + channel] = UInt8((Double(original[index + channel]) * (1 - amount) + Double(output[index + channel]) * amount).rounded())
    }; data[index + 3] = original[index + 3] }
  }

  private static func colorBytes(_ value: String) -> [UInt8] { let raw = value.hasPrefix("#") ? String(value.dropFirst()) : value
    guard raw.count == 6, let rgb = Int(raw, radix: 16) else { return [0, 255, 0] }; return [UInt8((rgb >> 16) & 255), UInt8((rgb >> 8) & 255), UInt8(rgb & 255)] }
  private static func chroma(_ r: Double, _ g: Double, _ b: Double) -> (Double, Double) { (-0.168736*r-0.331264*g+0.5*b, 0.5*r-0.418688*g-0.081312*b) }
  private static func curve(_ points: [[String: Any]]?, _ value: Double) -> Double { guard let points, points.count >= 2 else { return value }; let v = max(0, min(1, value))
    guard let right = points.firstIndex(where: { (number($0["x"]) ?? 0) >= v }), right > 0 else { return number(points[0]["y"]) ?? v }
    let a = points[right-1], b = points[right], ax = number(a["x"]) ?? 0, bx = number(b["x"]) ?? 1
    return (number(a["y"]) ?? 0) + ((number(b["y"]) ?? 1) - (number(a["y"]) ?? 0)) * (v - ax) / max(0.000001, bx - ax) }
  private static func rgbHsl(_ r: Double, _ g: Double, _ b: Double) -> (Double, Double, Double) { let high = max(r,max(g,b)), low = min(r,min(g,b)), delta = high-low, light = (high+low)/2
    if delta == 0 { return (0,0,light) }; let hue = high == r ? ((g-b)/delta+(g<b ? 6:0))*60 : high == g ? ((b-r)/delta+2)*60 : ((r-g)/delta+4)*60
    return (hue, delta/(1-abs(2*light-1)), light) }
  private static func hslRgb(_ h: Double, _ s: Double, _ l: Double) -> [Double] { let c=(1-abs(2*l-1))*s, x=c*(1-abs((h/60).truncatingRemainder(dividingBy:2)-1)), m=l-c/2
    let values = h<60 ? [c,x,0] : h<120 ? [x,c,0] : h<180 ? [0,c,x] : h<240 ? [0,x,c] : h<300 ? [x,0,c] : [c,0,x]; return values.map{$0+m} }
}
