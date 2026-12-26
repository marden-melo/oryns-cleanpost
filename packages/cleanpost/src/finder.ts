import { execFile } from 'node:child_process'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Answers } from './types.ts'

const run = promisify(execFile)

export const QUICK_ACTION = 'Conferir rótulo de IA.workflow'

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const shell = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`

const plist = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">${body}</plist>
`

const infoPlist = plist(`<dict><key>NSServices</key><array><dict>
<key>NSMenuItem</key><dict><key>default</key><string>Conferir rótulo de IA</string></dict>
<key>NSMessage</key><string>runWorkflowAsService</string>
<key>NSRequiredContext</key><dict><key>NSApplicationIdentifier</key><string>com.apple.finder</string></dict>
<key>NSSendFileTypes</key><array><string>public.image</string><string>public.movie</string></array>
</dict></array></dict>`)

function workflow(command: string): string {
  return plist(`<dict>
<key>AMApplicationBuild</key><string>523</string><key>AMApplicationVersion</key><string>2.10</string><key>AMDocumentVersion</key><string>2</string>
<key>actions</key><array><dict><key>action</key><dict>
<key>AMAccepts</key><dict><key>Container</key><string>List</string><key>Optional</key><true/><key>Types</key><array><string>com.apple.cocoa.string</string></array></dict>
<key>AMActionVersion</key><string>2.0.3</string><key>AMApplication</key><array><string>Automator</string></array>
<key>AMParameterProperties</key><dict><key>COMMAND_STRING</key><dict/><key>CheckedForUserDefaultShell</key><dict/><key>inputMethod</key><dict/><key>shell</key><dict/><key>source</key><dict/></dict>
<key>AMProvides</key><dict><key>Container</key><string>List</string><key>Types</key><array><string>com.apple.cocoa.string</string></array></dict>
<key>ActionBundlePath</key><string>/System/Library/Automator/Run Shell Script.action</string><key>ActionName</key><string>Run Shell Script</string>
<key>ActionParameters</key><dict><key>COMMAND_STRING</key><string>${escapeXml(command)}</string><key>CheckedForUserDefaultShell</key><true/><key>inputMethod</key><integer>1</integer><key>shell</key><string>/bin/zsh</string><key>source</key><string></string></dict>
<key>BundleIdentifier</key><string>com.apple.RunShellScript</string><key>CFBundleVersion</key><string>2.0.3</string>
<key>CanShowSelectedItemsWhenRun</key><false/><key>CanShowWhenRun</key><true/><key>Category</key><array><string>AMCategoryUtilities</string></array>
<key>Class Name</key><string>RunShellScriptAction</string><key>InputUUID</key><string>8F0B1C52-6A0E-4C52-9B1D-3B1E5B0C7A01</string><key>OutputUUID</key><string>8F0B1C52-6A0E-4C52-9B1D-3B1E5B0C7A02</string><key>UUID</key><string>8F0B1C52-6A0E-4C52-9B1D-3B1E5B0C7A03</string>
<key>UnlocalizedApplications</key><array><string>Automator</string></array><key>arguments</key><dict/><key>isViewVisible</key><integer>1</integer>
</dict><key>isViewVisible</key><integer>1</integer></dict></array>
<key>connectors</key><dict/>
<key>workflowMetaData</key><dict>
<key>applicationBundleID</key><string>com.apple.finder</string><key>inputTypeIdentifier</key><string>com.apple.Automator.fileSystemObject</string><key>outputTypeIdentifier</key><string>com.apple.Automator.nothing</string>
<key>presentationMode</key><integer>15</integer><key>processesInput</key><false/><key>serviceApplicationBundleID</key><string>com.apple.finder</string><key>serviceInputTypeIdentifier</key><string>com.apple.Automator.fileSystemObject</string><key>serviceOutputTypeIdentifier</key><string>com.apple.Automator.nothing</string><key>serviceProcessesInput</key><false/>
<key>systemImageName</key><string>NSActionTemplate</string><key>useAutomaticInputType</key><false/><key>workflowTypeIdentifier</key><string>com.apple.Automator.servicesMenu</string>
</dict></dict>`)
}

export const servicesFolder = () => join(homedir(), 'Library', 'Services')

export async function installQuickAction(cli: string, folder = servicesFolder()): Promise<string> {
  const target = join(folder, QUICK_ACTION)
  await mkdir(join(target, 'Contents'), { recursive: true })
  // Services do not read the shell profile, so the paths have to be complete.
  const command = `${shell(process.execPath)} ${shell(cli)} finder-abrir "$@"`
  await writeFile(join(target, 'Contents', 'Info.plist'), infoPlist)
  await writeFile(join(target, 'Contents', 'document.wflow'), workflow(command))
  return target
}

export async function removeQuickAction(folder = servicesFolder()): Promise<boolean> {
  const target = join(folder, QUICK_ACTION)
  const exists = await stat(target).then(
    () => true,
    () => false,
  )
  await rm(target, { recursive: true, force: true })
  return exists
}

async function dialog(question: string, options: string[]): Promise<number | null> {
  const quote = (text: string) => `"${text.replace(/["\\]/g, '\\$&')}"`
  const script = `choose from list {${options.map(quote).join(', ')}} with title "Oryns CleanPost" with prompt ${quote(question)} OK button name "Continuar" cancel button name "Cancelar"`
  const { stdout } = await run('osascript', ['-e', script])
  const index = options.indexOf(stdout.trim())
  return index < 0 ? null : index
}

/** The two questions, as Mac windows. Returns null when the person cancels. */
export async function askWithDialogs(): Promise<Answers | null> {
  const ai = await dialog('Como a IA participou?', [
    'Criou o conteúdo',
    'Editou uma parte importante',
    'Só um retoque pequeno',
    'Não usei IA',
  ])
  if (ai === null) return null
  const answers: Answers = { ai: (['created', 'edited', 'minor', 'none'] as const)[ai]! }
  if (ai < 2) {
    const real = await dialog('Dá para confundir com uma foto ou um vídeo real?', ['Sim', 'Não'])
    if (real === null) return null
    answers.realistic = real === 0
  }
  return answers
}

export async function openReport(html: string): Promise<void> {
  const folder = join(homedir(), 'Library', 'Caches', 'oryns-cleanpost')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const file = join(folder, 'relatorio.html')
  await writeFile(file, html, { mode: 0o600 })
  await run('open', [file])
}
