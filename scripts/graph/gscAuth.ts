/**
 * GSC OAuth 一度だけの同意フロー（refresh_token を取得して保存）
 *
 * 事前準備:
 *   1. GCP「OAuth同意画面」を 外部 で作成し、公開ステータスを「本番環境」にする
 *      （テスト中のままだと refresh_token が7日で失効し日次cronが止まるため）
 *   2. GCP「認証情報」→ OAuthクライアントID → アプリの種類「デスクトップ」を作成
 *   3. JSONをダウンロードし scripts/graph/.gsc-oauth-client.json に保存
 *
 * 実行:
 *   npx tsx scripts/graph/gscAuth.ts
 *   → ブラウザが開く → aniref.net のオーナーアカウントでログイン → 許可
 *   → scripts/graph/.gsc-token.json にトークン保存（以降は無人で動作）
 */
import * as http from 'http'
import type { AddressInfo } from 'net'
import { exec } from 'child_process'
import { makeOAuthClient, saveToken, GSC_SCOPE } from './gscClient'

async function main() {
  // デスクトップ型のloopbackリダイレクトで認可コードを受け取る
  const server = http.createServer()
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', res))
  const port = (server.address() as AddressInfo).port
  const redirectUri = `http://127.0.0.1:${port}`

  const client = makeOAuthClient(redirectUri)
  const authUrl = client.generateAuthUrl({ access_type: 'offline', scope: [GSC_SCOPE], prompt: 'consent' })

  console.log('\n次のURLをブラウザで開き、aniref.net のオーナーであるGoogleアカウントでGSC閲覧を許可してください:')
  console.log('（「このアプリは確認されていません」と出たら 詳細 → 続行 で進めてOK）\n')
  console.log(authUrl + '\n')
  if (process.platform === 'win32') exec(`start "" "${authUrl}"`)
  else if (process.platform === 'darwin') exec(`open "${authUrl}"`)

  const code: string = await new Promise((resolve, reject) => {
    server.on('request', (req, res) => {
      const u = new URL(req.url ?? '', redirectUri)
      const c = u.searchParams.get('code')
      const err = u.searchParams.get('error')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end('<html><body>認証が完了しました。このタブを閉じてターミナルに戻ってください。</body></html>')
      if (err) reject(new Error(`認可エラー: ${err}`))
      else if (c) resolve(c)
    })
    setTimeout(() => reject(new Error('タイムアウト（5分）。もう一度実行してください。')), 5 * 60 * 1000)
  })

  const { tokens } = await client.getToken(code)
  server.close()

  if (!tokens.refresh_token) {
    throw new Error(
      'refresh_token が取得できませんでした。\n' +
        'GCPの「OAuth同意画面」でこのアプリへの既存の許可を一度解除するか、別途 prompt=consent で再実行してください。',
    )
  }
  saveToken(tokens)
  console.log('✅ トークンを保存しました。`npx tsx scripts/graph/fetchGsc.ts` で取得テストできます。')
}

main().catch((e) => {
  console.error('❌ 失敗:', e instanceof Error ? e.message : e)
  process.exit(1)
})
