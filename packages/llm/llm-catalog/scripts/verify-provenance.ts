import { readdir, readFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA = resolve(__dirname, '../data')

async function main(): Promise<void> {
  const files = (await readdir(DATA)).filter(f => f.endsWith('.json') && f !== '.manifest.json')
  let failed = false
  for (const file of files) {
    const raw = await readFile(resolve(DATA, file), 'utf8')
    const json = JSON.parse(raw) as { provenance?: { source?: string; version?: string; hash?: string; syncedAt?: string } }
    if (!json.provenance?.source || !json.provenance?.version || !json.provenance?.hash || !json.provenance?.syncedAt) {
      console.error(`missing provenance in ${file}`)
      failed = true
    }
    if (!json.provenance.source.includes('pi-ai')) {
      console.error(`unexpected source in ${file}: ${json.provenance.source}`)
      failed = true
    }
  }
  if (failed) process.exit(1)
  console.log(`provenance gate: ${files.length} files ok`)
}

main().catch(e => { console.error(e); process.exit(1) })
