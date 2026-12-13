/**
 * GSC OAuth クライアント（共有モジュール）
 *
 * サービスアカウントのユーザー追加がSearch Console側で通らないため、
 * プロパティのオーナー自身のGoogleアカウントでOAuth認証する方式を採用。
 *
 * 必要物:
 *   - OAuthクライアント(デスクトップ)のJSON → scripts/graph/.gsc-oauth-client.json
 *     （または環境変数 GSC_OAUTH_CLIENT_ID / GSC_OAUTH_CLIENT_SECRET）
 *   - 一度だけ同意して得た refresh_token → scripts/graph/.gsc-token.json
 *     （`npx tsx scripts/graph/gscAuth.ts` で生成）
 */
import * as fs from 'fs'
import { OAuth2Client } from 'google-auth-library'

const CLIENT_FILE = process.env.GSC_OAUTH_CLIENT_FILE ?? 'scripts/graph/.gsc-oauth-client.json'
const TOKEN_FILE = process.env.GSC_TOKEN_FILE ?? 'scripts/graph/.gsc-token.json'
export const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly'

type ClientCreds = { client_id: string; client_secret: string }

export const loadClientCreds = (): ClientCreds => {
  if (process.env.GSC_OAUTH_CLIENT_ID && process.env.GSC_OAUTH_CLIENT_SECRET) {
    return { client_id: process.env.GSC_OAUTH_CLIENT_ID, client_secret: process.env.GSC_OAUTH_CLIENT_SECRET }
  }
  if (!fs.existsSync(CLIENT_FILE)) {
    throw new Error(
      `OAuthクライアント情報が見つかりません: ${CLIENT_FILE}\n` +
        'GCPで「OAuthクライアントID(デスクトップ)」を作成しJSONをこのパスに置くか、GSC_OAUTH_CLIENT_ID/SECRET を設定してください。',
    )
  }
  const j = JSON.parse(fs.readFileSync(CLIENT_FILE, 'utf8'))
  const c = j.installed ?? j.web ?? j
  if (!c.client_id || !c.client_secret) throw new Error(`OAuthクライアントJSONの形式が不正です: ${CLIENT_FILE}`)
  return { client_id: c.client_id, client_secret: c.client_secret }
}

export const makeOAuthClient = (redirectUri?: string): OAuth2Client => {
  const { client_id, client_secret } = loadClientCreds()
  return new OAuth2Client({ clientId: client_id, clientSecret: client_secret, redirectUri })
}

export const saveToken = (tokens: object): void => {
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2))
}

export const loadToken = (): { refresh_token?: string } => {
  if (!fs.existsSync(TOKEN_FILE)) {
    throw new Error(
      `GSCトークンが見つかりません: ${TOKEN_FILE}\n` +
        '先に `npx tsx scripts/graph/gscAuth.ts` を実行して一度だけ同意してください。',
    )
  }
  return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'))
}

// 認証済みクライアント（取得用）。保存済み refresh_token でアクセストークンを自動更新する。
export const makeAuthedClient = (): OAuth2Client => {
  const client = makeOAuthClient()
  const token = loadToken()
  if (!token.refresh_token) {
    throw new Error('保存トークンに refresh_token がありません。gscAuth.ts を再実行してください。')
  }
  client.setCredentials({ refresh_token: token.refresh_token })
  return client
}
