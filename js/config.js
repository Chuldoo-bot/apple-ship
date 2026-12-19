// ─────────────────────────────────────────────────────────────
// 온라인 저장소(Supabase) 연결 정보
//
// 비워 두면 → 이 휴대폰 안에만 저장 (예전 방식)
// 채우면   → 가족 공용 계정으로 로그인해서 여러 폰이 같은 목록을 봐요
//
// Supabase 사이트 → Project Settings → API 에 있는 두 값을 그대로 붙여 넣으세요.
//   SUPABASE_URL      : https://xxxx.supabase.co
//   SUPABASE_ANON_KEY : anon / public 키 (공개돼도 괜찮은 키. 로그인 없이는 아무것도 못 봐요)
//   ⚠️ service_role 키는 절대 넣지 마세요.
// ─────────────────────────────────────────────────────────────
export const SUPABASE_URL = 'https://eragzfsuczgcwskhbcvb.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_rVnZZvW6rPkSRo7AqqEpHQ_C4Gm1ED6';
