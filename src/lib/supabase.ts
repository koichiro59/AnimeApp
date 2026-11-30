import { createClient } from '@supabase/supabase-js'

// サーバー・クライアント両方で使用できるシングルトン
// NEXT_PUBLIC_ プレフィックスにより CSR でも参照可能
// 環境変数が未設定でもモジュール読み込み時に throw しないようフォールバック値を用意する
// (Vercel Preview等で変数未設定でもビルドを落とさないため。実データ取得は実行時に失敗し得る)
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co'
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
