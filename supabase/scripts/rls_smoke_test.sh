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

new_uuid() { python3 -c "import uuid; print(uuid.uuid4())"; }

echo "== 登录 A =="
RESP_A=$(login "usera@test.com")
TOKEN_A=$(echo "$RESP_A" | python3 -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
UID_A=$(echo "$RESP_A" | python3 -c "import sys,json;print(json.load(sys.stdin)['user']['id'])")

echo "== 登录 B =="
RESP_B=$(login "userb@test.com")
TOKEN_B=$(echo "$RESP_B" | python3 -c "import sys,json;print(json.load(sys.stdin)['access_token'])")
UID_B=$(echo "$RESP_B" | python3 -c "import sys,json;print(json.load(sys.stdin)['user']['id'])")

# 注意：不用 Prefer: return=representation。
# 用户在还没被加进 trip_members 之前，trips 的 SELECT 策略（is_trip_member）
# 对这一行是 false，INSERT ... RETURNING 会因为"读不回刚插入的行"报
# 42501 row-level security 错误——这是先有鸡还是先有蛋的坑，真实产品里
# POST /api/trips 走后端 service_role 一次性把 trip + trip_members 都插入，
# 不会遇到这个问题。这里我们自己生成 id，插入时不要求返回数据来绕开它。
create_trip() {
  local token=$1 uid=$2 code=$3 trip_id=$4
  local http_code body
  body=$(mktemp)
  http_code=$(curl -s -o "$body" -w "%{http_code}" -X POST "$PROJECT_URL/rest/v1/trips" \
    -H "apikey: $ANON_KEY" -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" -H "Prefer: return=minimal" \
    -d "{\"id\":\"$trip_id\",\"owner_id\":\"$uid\",\"title\":\"测试行程\",\"market\":\"domestic\",\"destination_city\":\"成都\",\"destination_country\":\"CN\",\"start_date\":\"2026-10-01\",\"end_date\":\"2026-10-04\",\"party_size\":1,\"currency\":\"CNY\",\"invite_code\":\"$code\"}")
  if [[ "$http_code" != "201" ]]; then
    echo "建 trip 失败（HTTP $http_code）：$(cat "$body")" >&2
    rm -f "$body"
    return 1
  fi
  rm -f "$body"
}

join_as_owner() {
  local token=$1 uid=$2 trip_id=$3
  local http_code body
  body=$(mktemp)
  http_code=$(curl -s -o "$body" -w "%{http_code}" -X POST "$PROJECT_URL/rest/v1/trip_members" \
    -H "apikey: $ANON_KEY" -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" \
    -d "{\"trip_id\":\"$trip_id\",\"user_id\":\"$uid\",\"role\":\"owner\"}")
  if [[ "$http_code" != "201" ]]; then
    echo "加入 trip_members 失败（HTTP $http_code）：$(cat "$body")" >&2
    rm -f "$body"
    return 1
  fi
  rm -f "$body"
}

echo "== A 建 trip =="
TRIP_A=$(new_uuid)
create_trip "$TOKEN_A" "$UID_A" "AAAA01" "$TRIP_A"
join_as_owner "$TOKEN_A" "$UID_A" "$TRIP_A"
echo "A 的 trip id: $TRIP_A"

echo "== B 建 trip =="
TRIP_B=$(new_uuid)
create_trip "$TOKEN_B" "$UID_B" "BBBB01" "$TRIP_B"
join_as_owner "$TOKEN_B" "$UID_B" "$TRIP_B"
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
