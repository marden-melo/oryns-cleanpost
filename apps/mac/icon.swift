import Cocoa

// Usage: swift icon.swift <svg> <output.png> <pixels> [padding]
let arguments = CommandLine.arguments
let pixels = Int(arguments[3])!
let padding = arguments.count > 4 ? CGFloat(Double(arguments[4])!) : 0
let image = NSImage(contentsOfFile: arguments[1])!
let bitmap = NSBitmapImageRep(
  bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8,
  samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0,
  bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
let side = CGFloat(pixels)
image.draw(in: NSRect(x: 0, y: 0, width: side, height: side).insetBy(dx: side * padding, dy: side * padding))
NSGraphicsContext.current?.flushGraphics()
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: arguments[2]))
