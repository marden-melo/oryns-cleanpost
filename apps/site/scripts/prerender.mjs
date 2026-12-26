// Puts the first screen and the rules in the HTML, for search engines and slow connections.
import { readFile, writeFile } from 'node:fs/promises'

const { render } = await import(new URL('../build/ssr/prerender.js', import.meta.url))
const file = new URL('../dist/index.html', import.meta.url)
const html = await readFile(file, 'utf8')
const empty = '<div id="root"></div>'
if (!html.includes(empty)) throw new Error('root not found')
await writeFile(
  file,
  html.replace(empty, () => `<div id="root">${render()}</div>`),
)
