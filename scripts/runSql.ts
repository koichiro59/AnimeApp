/**
 * runSql.ts
 * 大きなSQLファイルをSupabase(Postgres)へ直接接続して実行する。
 * SQL Editorの「Query is too large」制限を回避するためのもの。
 *
 * 前提: .env.local に接続文字列を追加
 *   SUPABASE_DB_URL=postgresql://postgres.xxxx:[PASSWORD]@aws-0-xxx.pooler.supabase.com:5432/postgres
 *   (Supabase > Project Settings > Database > Connection string > "Session pooler"(IPv4) 推奨)
 *
 * 使い方:
 *   npx tsx scripts/runSql.ts scripts/sql/patches/16_backfill_anilist_free.sql
 *   npx tsx scripts/runSql.ts <file> --dry   # 実行せず件数だけ確認
 */
import * as fs from 'fs'
import * as dotenv from 'dotenv'
import { Client } from 'pg'

dotenv.config({ path: '.env.local' })

const file = process.argv[2]
const dry = process.argv.includes('--dry')
const BATCH = 500 // この件数ごとにトランザクションをコミット

if (!file) { console.error('ファイルを指定してください'); process.exit(1) }
const conn = process.env.SUPABASE_DB_URL
if (!conn) { console.error('.env.local に SUPABASE_DB_URL を設定してください'); process.exit(1) }

// 1行=1 UPDATE 文。末尾が ; で閉じている完全な文だけ対象(生成途中の半端な行は除外)
const raw = fs.readFileSync(file, 'utf-8')
const statements = raw
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l.startsWith('UPDATE') && l.endsWith(';'))

console.log(`対象SQL文: ${statements.length}（ファイル: ${file}）`)
if (dry) { process.exit(0) }

async function main() {
  const client = new Client({ connectionString: conn, ssl: { rejectUnauthorized: false } })
  await client.connect()
  console.log('接続OK。実行開始...')
  let done = 0
  try {
    for (let i = 0; i < statements.length; i += BATCH) {
      const chunk = statements.slice(i, i + BATCH)
      await client.query('BEGIN')
      for (const sql of chunk) await client.query(sql)
      await client.query('COMMIT')
      done += chunk.length
      console.log(`  ${done}/${statements.length} 適用`)
    }
    console.log(`完了: ${done} 文を適用しました`)
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('エラーで中断(直前のバッチはロールバック):', (e as Error).message)
    process.exitCode = 1
  } finally {
    await client.end()
  }
}

main()
