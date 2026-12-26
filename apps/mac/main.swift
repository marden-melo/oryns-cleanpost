import Cocoa
import ServiceManagement
import UniformTypeIdentifiers
import WebKit

/// Serves the page bundled in the app, and the files the person chose, without a network.
/// Page and files share one origin, so the page's own security policy stays as it is on the web.
final class PageServer: NSObject, WKURLSchemeHandler {
  static let scheme = "cleanpost"
  static let home = URL(string: "\(scheme)://app/index.html")!

  private let root = Bundle.main.resourceURL!.appendingPathComponent("site").standardizedFileURL
  private let queue = DispatchQueue(label: "page-server", qos: .userInitiated)
  private var files: [String: URL] = [:]
  private var active = Set<ObjectIdentifier>()

  /// Makes one chosen file readable by the page, at an address nobody can guess.
  func share(_ file: URL) -> String {
    let id = UUID().uuidString
    files[id] = file
    return "./__file/\(id)"
  }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    let url = task.request.url!
    let id = ObjectIdentifier(task)
    active.insert(id)
    var file = root.appendingPathComponent(url.path).standardizedFileURL
    if url.path.hasPrefix("/__file/") {
      guard let shared = files.removeValue(forKey: url.lastPathComponent) else { return fail(task, id) }
      file = shared
    } else if !file.path.hasPrefix(root.path + "/") {
      return fail(task, id)
    }
    queue.async {
      let data = try? Data(contentsOf: file, options: .mappedIfSafe)
      DispatchQueue.main.async {
        guard self.active.contains(id) else { return }
        guard let data else { return self.fail(task, id) }
        self.active.remove(id)
        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType
        let headers = [
          "Content-Type": Self.types[file.pathExtension] ?? type ?? "application/octet-stream",
          "Content-Length": String(data.count),
          "Cache-Control": "no-store",
        ]
        task.didReceive(
          HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
      }
    }
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
    active.remove(ObjectIdentifier(task))
  }

  private func fail(_ task: WKURLSchemeTask, _ id: ObjectIdentifier) {
    active.remove(id)
    task.didFailWithError(URLError(.fileDoesNotExist))
  }

  /// The types a module, a worker and WebAssembly are strict about.
  private static let types = [
    "html": "text/html; charset=utf-8", "js": "text/javascript", "css": "text/css",
    "wasm": "application/wasm", "svg": "image/svg+xml", "woff2": "font/woff2",
  ]
}

/// Lets a file be dropped on the menu bar icon. Clicks go through to the button below it.
final class DropView: NSView {
  var onDrop: ([URL]) -> Void = { _ in }

  override init(frame: NSRect) {
    super.init(frame: frame)
    registerForDraggedTypes([.fileURL])
  }

  required init?(coder: NSCoder) { nil }
  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  private func urls(_ info: NSDraggingInfo) -> [URL] {
    let options: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]
    return info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: options) as? [URL] ?? []
  }

  override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
    urls(sender).isEmpty ? [] : .copy
  }

  override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
    let files = urls(sender)
    DispatchQueue.main.async { self.onDrop(files) }
    return !files.isEmpty
  }
}

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
  WKDownloadDelegate, NSMenuDelegate
{
  private let server = PageServer()
  private var item: NSStatusItem!
  private var window: NSWindow!
  private var web: WKWebView!
  private var loaded = false
  private var waiting: [URL] = []
  private let menu = NSMenu()
  private let login = NSMenuItem(
    title: "Abrir ao iniciar o Mac", action: #selector(toggleLogin), keyEquivalent: "")

  func applicationDidFinishLaunching(_ notification: Notification) {
    makeWindow()
    makeMainMenu()
    makeStatusItem()
    if let path = CommandLine.arguments.drop(while: { $0 != "--self-test" }).dropFirst().first {
      selfTest(URL(fileURLWithPath: path))
    } else if waiting.isEmpty {
      show()
    }
  }

  func application(_ application: NSApplication, open urls: [URL]) { check(urls) }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    show()
    return false
  }

  // MARK: Window

  private func makeWindow() {
    let configuration = WKWebViewConfiguration()
    configuration.setURLSchemeHandler(server, forURLScheme: PageServer.scheme)
    configuration.websiteDataStore = .nonPersistent()
    configuration.userContentController.addUserScript(
      WKUserScript(
        source: "document.documentElement.classList.add('app')",
        injectionTime: .atDocumentStart, forMainFrameOnly: true))
    web = WKWebView(frame: .zero, configuration: configuration)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.underPageBackgroundColor = NSColor(red: 12 / 255, green: 22 / 255, blue: 38 / 255, alpha: 1)

    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1120, height: 800),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Oryns CleanPost"
    window.titlebarAppearsTransparent = true
    window.appearance = NSAppearance(named: .darkAqua)
    window.backgroundColor = web.underPageBackgroundColor
    window.contentMinSize = NSSize(width: 380, height: 480)
    window.isReleasedWhenClosed = false
    window.contentView = web
    window.center()
    window.setFrameAutosaveName("main")
    web.load(URLRequest(url: PageServer.home))
  }

  private func show() {
    NSApp.activate(ignoringOtherApps: true)
    window.makeKeyAndOrderFront(nil)
  }

  private func check(_ urls: [URL]) {
    guard !urls.isEmpty else { return }
    waiting += urls
    if window != nil { show() }
    if loaded { deliver() }
  }

  /// Hands the files to the page through the same event the browser version uses.
  private func deliver() {
    let list = waiting.map { ["name": $0.lastPathComponent, "from": server.share($0)] }
    waiting = []
    guard !list.isEmpty else { return }
    // The load event can come before the page starts listening.
    let script = """
      for (let n = 0; n < 200 && !document.documentElement.dataset.ready; n++) {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      const files = await Promise.all(list.map(async ({ name, from }) => {
        const blob = await (await fetch(from)).blob()
        return new File([blob], name, { type: blob.type })
      }))
      window.dispatchEvent(new CustomEvent('cleanpost:files', { detail: files }))
      """
    web.callAsyncJavaScript(script, arguments: ["list": list], in: nil, in: .page) { result in
      if case .failure = result { self.alert("Não deu para abrir o arquivo.", "Confira se ele ainda existe.") }
    }
  }

  private func alert(_ title: String, _ text: String) {
    let alert = NSAlert()
    alert.messageText = title
    alert.informativeText = text
    alert.beginSheetModal(for: window)
  }

  // MARK: Menus

  private func makeStatusItem() {
    item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    let icon = NSImage(named: "menu")
    icon?.isTemplate = true
    icon?.size = NSSize(width: 18, height: 18)
    item.button?.image = icon
    item.button?.setAccessibilityLabel("Oryns CleanPost")
    item.button?.toolTip = "Solte uma foto ou um vídeo aqui para conferir"
    if let button = item.button {
      let drop = DropView(frame: button.bounds)
      drop.autoresizingMask = [.width, .height]
      drop.onDrop = { [weak self] in self?.check($0) }
      button.addSubview(drop)
    }
    menu.delegate = self
    menu.addItem(withTitle: "Conferir arquivo…", action: #selector(pick), keyEquivalent: "")
    menu.addItem(withTitle: "Abrir o CleanPost", action: #selector(open), keyEquivalent: "")
    menu.addItem(.separator())
    menu.addItem(login)
    menu.addItem(.separator())
    menu.addItem(withTitle: "Sair", action: #selector(NSApplication.terminate), keyEquivalent: "")
    item.menu = menu
  }

  func menuNeedsUpdate(_ menu: NSMenu) {
    login.state = SMAppService.mainApp.status == .enabled ? .on : .off
  }

  /// Without this menu the usual shortcuts (copy, paste, close, quit) do nothing.
  private func makeMainMenu() {
    let main = NSMenu()
    func add(_ title: String, _ entries: [(String, Selector, String)]) {
      let sub = NSMenu(title: title)
      for (name, action, key) in entries {
        sub.addItem(withTitle: name, action: action, keyEquivalent: key)
      }
      let holder = NSMenuItem()
      holder.submenu = sub
      main.addItem(holder)
    }
    add("Oryns CleanPost", [("Sair", #selector(NSApplication.terminate), "q")])
    add("Arquivo", [
      ("Conferir arquivo…", #selector(pick), "o"),
      ("Fechar janela", #selector(NSWindow.performClose), "w"),
    ])
    add("Editar", [
      ("Copiar", #selector(NSText.copy(_:)), "c"),
      ("Colar", #selector(NSText.paste(_:)), "v"),
      ("Selecionar tudo", #selector(NSText.selectAll(_:)), "a"),
    ])
    NSApp.mainMenu = main
  }

  @objc private func open() { show() }

  @objc private func pick() {
    show()
    let panel = filePanel(multiple: true)
    panel.beginSheetModal(for: window) { if $0 == .OK { self.check(panel.urls) } }
  }

  @objc private func toggleLogin() {
    let service = SMAppService.mainApp
    do {
      if service.status == .enabled { try service.unregister() } else { try service.register() }
    } catch {
      show()
      alert("Não deu para mudar a abertura automática.", error.localizedDescription)
    }
  }

  private func filePanel(multiple: Bool) -> NSOpenPanel {
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [.image, .mpeg4Movie, .quickTimeMovie]
    panel.allowsMultipleSelection = multiple
    return panel
  }

  // MARK: Page

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    loaded = true
    deliver()
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
  ) {
    let url = action.request.url
    if action.shouldPerformDownload { return decisionHandler(.download) }
    if url?.scheme == PageServer.scheme { return decisionHandler(.allow) }
    // Only a click opens the browser. The page itself never leaves the app.
    if action.navigationType == .linkActivated, let url, url.scheme == "https" {
      NSWorkspace.shared.open(url)
    }
    decisionHandler(.cancel)
  }

  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void
  ) {
    let panel = filePanel(multiple: parameters.allowsMultipleSelection)
    panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
  }

  func webView(_ web: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    download.delegate = self
  }

  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
    completionHandler: @escaping @MainActor (URL?) -> Void
  ) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = suggestedFilename
    panel.beginSheetModal(for: window) { answer in
      guard answer == .OK, let url = panel.url else { return completionHandler(nil) }
      // The panel already asked before replacing, and WebKit refuses a path that exists.
      try? FileManager.default.removeItem(at: url)
      completionHandler(url)
    }
  }

  // MARK: Self test

  /// `--self-test <file>` checks one file inside the real app, prints the page's answer and quits.
  private func selfTest(_ file: URL) {
    check([file])
    let limit = Date().addingTimeInterval(40)
    let script = "document.querySelector('.verdict, .message[role=alert]')?.innerText ?? ''"
    Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { _ in
      self.web.evaluateJavaScript(script) { value, _ in
        let text = value as? String ?? ""
        guard !text.isEmpty || Date() > limit else { return }
        print(text.isEmpty ? "timeout" : text)
        exit(text.isEmpty ? 1 : 0)
      }
    }
  }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.run()
