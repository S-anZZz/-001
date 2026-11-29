#!/bin/bash
# stop.sh：停止 Tomcat 与 Node 后端（带超时，避免卡住）
#
# 修复点：catalina stop 默认可能长时间不返回；Node 用 pidfile + 端口兜底两种方式停。

set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE="$ROOT/tomcat-base"
TC_HOME="${TC_HOME:-/opt/homebrew/opt/tomcat@9/libexec}"
CATALINA="${CATALINA:-/opt/homebrew/opt/tomcat@9/bin/catalina}"
NODE_PORT="${NODE_PORT:-3000}"
SHUTDOWN_PORT="${SHUTDOWN_PORT:-8015}"

echo "== add work 本地环境停止 =="

# ---------- 1) 停 Tomcat ----------
if CATALINA_HOME="$TC_HOME" CATALINA_BASE="$BASE" "$CATALINA" stop 10 -force >/dev/null 2>&1; then
  echo "✔ Tomcat 已停止"
else
  echo "⚠ Tomcat 关闭命令未成功（可能本来就没运行）"
fi

# ---------- 2) 停 Node ----------
STOPPED=0
if [ -f "$BASE/node.pid" ]; then
  PID="$(cat "$BASE/node.pid" 2>/dev/null || true)"
  if [ -n "${PID:-}" ] && kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    for _ in $(seq 1 10); do kill -0 "$PID" 2>/dev/null || break; sleep 1; done
    kill -9 "$PID" 2>/dev/null || true
    STOPPED=1
    echo "✔ Node 后端已停止（pid ${PID}）"
  fi
  rm -f "$BASE/node.pid"
fi

# pidfile 缺失/失效时，按端口兜底
if [ "$STOPPED" = "0" ] && command -v lsof >/dev/null 2>&1; then
  PIDS="$(lsof -ti tcp:"$NODE_PORT" 2>/dev/null || true)"
  if [ -n "${PIDS:-}" ]; then
    echo "$PIDS" | xargs -r kill 2>/dev/null || true
    sleep 1
    echo "$PIDS" | xargs -r kill -9 2>/dev/null || true
    echo "✔ 已按端口 $NODE_PORT 停止 Node"
    STOPPED=1
  fi
fi

[ "$STOPPED" = "0" ] && echo "✔ Node 后端未在运行"

# ---------- 3) 结果确认 ----------
sleep 1
if command -v lsof >/dev/null 2>&1; then
  lsof -nP -iTCP:"$SHUTDOWN_PORT" -sTCP:LISTEN >/dev/null 2>&1 \
    && echo "⚠ $SHUTDOWN_PORT 仍在监听，Tomcat 可能未完全退出" \
    || echo "✔ 端口已释放"
fi
echo "✔ 停止完成"
