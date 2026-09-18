#!/usr/bin/env bash
# Task 0.2 验收：RLS 反例测试。
# 用法：把下面三个变量换成真实值后执行 bash supabase/scripts/rls_smoke_test.sh
set -euo pipefail

PROJECT_URL="https://xxxx.supabase.co"     # 换成 wanderlist-dev 的 Project URL
ANON_KEY="换成 anon public key"
PASSWORD="Test1234!"                        # 两个测试账号共用的密码

login() {
  curl -s -X POST "$PROJECT_URL/auth/v1/token?grant_type=password" \
    -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
    -d "{\"email\":\"$1\",\"password\":\"$PASSWORD\"}"
}

jwt_sub() {
  # 从 JWT 的 payload 段解出 sub claim，用来跟 UID 变量做交叉验证
  python3 -c "
import base64, json, sys
token = sys.stdin.read().strip()
payload = token.split('.')[1]
payload += '=' * (-len(payload) % 4)
print(json.loads(base64.urlsafe_b64decode(payload))['sub'])
"
}

echo "== 登录 A =="
RESP_A=$(login "usera@test.com")
TOKEN_A=$(echo "$RESP_A" | python3 -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
UID_A=$(echo "$RESP_A" | python3 -c "import sys,json;print(json.load(sys.stdin)['user']['id'])")
echo "调试：UID_A=$UID_A  JWT_A的sub=$(echo "$TOKEN_A" | jwt_sub)"

echo "== 登录 B =="
RESP_B=$(login "userb@test.com")
TOKEN_B=$(echo "$RESP_B" | python3 -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
UID_B=$(echo "$RESP_B" | python3 -c "import sys,json;print(json.load(sys.stdin)['user']['id'])")
echo "调试：UID_B=$UID_B  JWT_B的sub=$(echo "$TOKEN_B" | jwt_sub)"

create_trip() {
  local token=$1 uid=$2 code=$3
  curl -s -X POST "$PROJECT_URL/rest/v1/trips" \
    -H "apikey: $ANON_KEY" -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" -H "Prefer: return=representation" \
    -d "{\"owner_id\":\"$uid\",\"title\":\"测试行程\",\"market\":\"domestic\",\"destination_city\":\"成都\",\"destination_country\":\"CN\",\"start_date\":\"2026-10-01\",\"end_date\":\"2026-10-04\",\"party_size\":1,\"currency\":\"CNY\",\"invite_code\":\"$code\"}"
}

join_as_owner() {
  local token=$1 uid=$2 trip_id=$3
  curl -s -X POST "$PROJECT_URL/rest/v1/trip_members" \
    -H "apikey: $ANON_KEY" -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" \
    -d "{\"trip_id\":\"$trip_id\",\"user_id\":\"$uid\",\"role\":\"owner\"}"
}

extract_id() {
  # 插入成功时 PostgREST 返回 [{...}]；失败时返回 {"code":...,"message":...}。
  # 两种情况都打印原始响应方便排错，失败时非零退出。
  python3 -c "
import sys, json
raw = sys.stdin.read()
try:
    data = json.loads(raw)
except json.JSONDecodeError:
    print('响应不是合法 JSON:', raw, file=sys.stderr)
    sys.exit(1)
if isinstance(data, list) and data:
    print(data[0]['id'])
else:
    print('插入失败，原始响应:', json.dumps(data, ensure_ascii=False), file=sys.stderr)
    sys.exit(1)
"
}

echo "== A 建 trip =="
RESP_TRIP_A=$(create_trip "$TOKEN_A" "$UID_A" "AAAA01")
TRIP_A=$(echo "$RESP_TRIP_A" | extract_id)
join_as_owner "$TOKEN_A" "$UID_A" "$TRIP_A" > /dev/null
echo "A 的 trip id: $TRIP_A"

echo "== B 建 trip =="
RESP_TRIP_B=$(create_trip "$TOKEN_B" "$UID_B" "BBBB01")
TRIP_B=$(echo "$RESP_TRIP_B" | extract_id)
join_as_owner "$TOKEN_B" "$UID_B" "$TRIP_B" > /dev/null
echo "B 的 trip id: $TRIP_B"

echo
echo "== 反例测试：B 读自己的 trip（期望 1 行）=="
curl -s "$PROJECT_URL/rest/v1/trips?id=eq.$TRIP_B&select=id,title" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN_B"
echo

echo "== 反例测试：B 读 A 的 trip（期望 0 行，返回 []）=="
curl -s "$PROJECT_URL/rest/v1/trips?id=eq.$TRIP_A&select=id,title" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN_B"
echo
