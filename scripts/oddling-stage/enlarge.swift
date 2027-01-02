import VideoToolbox
import CoreImage
import Foundation
let a = CommandLine.arguments
let inDir = a[1], outDir = a[2]
let N = 256
let cfg = VTLowLatencySuperResolutionScalerConfiguration(frameWidth: N, frameHeight: N, scaleFactor: 4)
let p = VTFrameProcessor()
try p.startSession(configuration: cfg)
func pool(_ attrs: [String: any Sendable], _ w: Int, _ h: Int) -> CVPixelBuffer {
  var pb: CVPixelBuffer?
  let fmt = (attrs[kCVPixelBufferPixelFormatTypeKey as String] as? NSNumber)?.uint32Value ?? kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
  CVPixelBufferCreate(nil, w, h, fmt, [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary, kCVPixelBufferMetalCompatibilityKey: true] as CFDictionary, &pb)
  return pb!
}
print(cfg.sourcePixelBufferAttributes, cfg.destinationPixelBufferAttributes)
let ctx = CIContext()
for f in try FileManager.default.contentsOfDirectory(atPath: inDir).sorted() where f.hasSuffix(".png") {
  guard let ci = CIImage(contentsOf: URL(fileURLWithPath: inDir + "/" + f)) else { continue }
  let s = pool(cfg.sourcePixelBufferAttributes, N, N), d = pool(cfg.destinationPixelBufferAttributes, N*4, N*4)
  ctx.render(ci, to: s)
  let t = CMTime(value: 0, timescale: 30)
  let params = VTLowLatencySuperResolutionScalerParameters(sourceFrame: VTFrameProcessorFrame(buffer: s, presentationTimeStamp: t)!, destinationFrame: VTFrameProcessorFrame(buffer: d, presentationTimeStamp: t)!)
  let sem = DispatchSemaphore(value: 0)
  Task.detached { do { _ = try await p.process(parameters: params) } catch { print("err", f, error) }; sem.signal() }
  sem.wait()
  try ctx.writePNGRepresentation(of: CIImage(cvPixelBuffer: d), to: URL(fileURLWithPath: outDir + "/" + f), format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
}
p.endSession()
