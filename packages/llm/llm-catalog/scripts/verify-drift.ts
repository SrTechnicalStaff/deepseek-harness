import { readdir, readFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA = resolve(__dirname, '../data')

// Drift gates: known enums must cover every vendored value or this script fails (D-V05)
const KNOWN_MODALITIES = new Set(['text', 'image'])
const KNOWN_LEVELS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
const KNOWN_APIS = new Set([
  'openai-completions', 'openai-responses', 'anthropic-messages',
  'azure-openai-responses', 'openai-codex-responses', 'bedrock-converse-stream',
  'google-generative-ai', 'google-vertex', 'mistral-conversations',
])

async function main(): Promise<void> {
  const files = (await readdir(DATA)).filter(f => f.endsWith('.json') && f !== '.manifest.json')
  let failed = false
  for (const file of files) {
    const json = JSON.parse(await readFile(resolve(DATA, file), 'utf8')) as { models: Record<string, Record<string, { id: string; api: string; input: string[]; thinkingLevelMap?: Record<string, unknown> }>> }
    for (const [api, models] of Object.entries(json.models)) {
      if (!KNOWN_APIS.has(api)) {
        console.error(`drift gate: provider file ${file} has unclassified api ${api}`)
        failed = true
      }
      for (const model of Object.values(models)) {
        for (const mod of model.input ?? []) {
          if (!KNOWN_MODALITIES.has(mod)) {
            console.error(`drift gate: model ${model.id} modality ${mod} in ${file}`)
            failed = true
          }
        }
        if (model.thinkingLevelMap) {
          for (const level of Object.keys(model.thinkingLevelMap)) {
            if (!KNOWN_LEVELS.has(level)) {
              console.error(`drift gate: model ${model.id} thinking level ${level} in ${file}`)
              failed = true
            }
          }
        }
      }
    }
  }
  if (failed) process.exit(1)
  console.log(`drift gate: ${files.length} files ok`)
}

main().catch(e => { console.error(e); process.exit(1) })
