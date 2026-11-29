#!/bin/bash
# start.sh：一键启动本地 Tomcat 部署环境（Tomcat 前端 + Node 后端 + 本地 MySQL）
#
# 相比旧版修复了四个问题：
#   1. 不再用 set -e 包住所有检查，避免某项探测失败导致脚本中途退出；
#   2. 所有等待都带超时，不会无限轮询卡死终端；
#   3. 兼容 macOS（没有 setsid），Node 用 nohup 后台启动并写 pid；
#   4. 启动前自动把 public/ 同步到 webapps/ROOT，杜绝「改了前端但 8081 还是旧页面」。

set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"       # 项目根目录
BASE="$ROOT/tomcat-base"                       # 自定义 CATALINA_BASE
TC_HOME="${TC_HOME:-/opt/homebrew/opt/tomcat@9/libexec}"   # Tomcat 安装目录（可用环境变量覆盖）
CATALINA="${CATALINA:-/opt/homebrew/opt/tomcat@9/bin/catalina}"
WEBAPP="$BASE/webapps/ROOT"                    # Tomcat 静态站点目录
NODE_PORT="${NODE_PORT:-3000}"                 # Node 后端端口
HTTP_PORT="${HTTP_PORT:-8081}"                 # Tomcat HTTP 端口
SHUTDOWN_PORT="${SHUTDOWN_PORT:-8015}"         # Tomcat 关闭端口（用于识别「这是我们的 Tomcat」）

mkdir -p "$BASE/logs"

# ---------- 工具函数 ----------
# 端口是否有进程在监听：优先 lsof，其次 nc，最后 curl（三种都不可用时返回 1）
port_listening() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 && return 0 || return 1
  fi
  if command -v nc >/dev/null 2>&1; then
    nc -z -w 2 127.0.0.1 "$port" >/dev/null 2>&1 && return 0 || return 1
  fi
  curl -s -o /dev/null -m 2 "http://127.0.0.1:$port/" && return 0 || return 1
}

# HTTP 健康检查（带超时，只关心状态码是否为 2xx/3xx）
http_ok() {
  local url="$1" code
  code="$(curl -s -o /dev/null -m 2 -w '%{http_code}' "$url" 2>/dev/null || echo 000)"
  case "$code" in 2*|3*) return 0 ;; *) return 1 ;; esac
}

# 有限次等待：wait_until <秒数> <命令...>
wait_until() {
  local limit="$1"; shift
  local i=0
  while [ "$i" -lt "$limit" ]; do
    "$@" && return 0
    sleep 1
    i=$((i + 1))
  done
  return 1
}

echo "== add work 本地环境启动 =="

# ---------- 0) 端口占用检查 ----------
if port_listening "$HTTP_PORT"; then
  if port_listening "$SHUTDOWN_PORT"; then
    echo "✔ Tomcat 已在运行（$HTTP_PORT / ${SHUTDOWN_PORT}），跳过启动"
    TOMCAT_RUNNING=1
  else
    echo "⚠ $HTTP_PORT 已被其它进程占用（不是本项目的 Tomcat，关闭端口 $SHUTDOWN_PORT 无监听）"
    echo "  请先停掉占用进程，或修改 tomcat-base/conf/server.xml 的 Connector 端口"
    exit 1
  fi
else
  TOMCAT_RUNNING=0
fi

# ---------- 1) MySQL 连通性 ----------
if ! port_listening 3306; then
  echo "❌ 本地 MySQL 未启动（127.0.0.1:3306）"
  echo "  macOS: brew services start mysql"
  exit 1
fi
echo "✔ MySQL 3306 可连"

# ---------- 2) 同步前端静态文件到 Tomcat ----------
if command -v rsync >/dev/null 2>&1; then
  mkdir -p "$WEBAPP"
  rsync -a --delete --exclude 'WEB-INF' "$ROOT/public/" "$WEBAPP/" \
    && echo "✔ 已同步 public/ → webapps/ROOT" \
    || { echo "❌ 静态文件同步失败（rsync）"; exit 1; }
else
  echo "⚠ 未找到 rsync，改用 cp（不会删除旧文件）"
  mkdir -p "$WEBAPP"
  cp -R "$ROOT/public/." "$WEBAPP/" 2>/dev/null && echo "✔ 已复制 public/ → webapps/ROOT"
fi

# ---------- 3) Node 后端 ----------
if http_ok "http://127.0.0.1:$NODE_PORT/healthz"; then
  echo "✔ Node 后端已在运行（:${NODE_PORT}）"
else
  echo "▶ 启动 Node 后端（:${NODE_PORT}）"
  ( cd "$ROOT" && nohup node server.js > "$BASE/logs/node.log" 2>&1 & echo $! > "$BASE/node.pid" )
  if wait_until 20 http_ok "http://127.0.0.1:$NODE_PORT/healthz"; then
    echo "✔ Node 后端就绪（pid $(cat "$BASE/node.pid" 2>/dev/null)）"
  else
    echo "❌ Node 后端启动失败，最近日志："
    tail -n 15 "$BASE/logs/node.log" 2>/dev/null
    exit 1
  fi
fi

# ---------- 4) Tomcat ----------
if [ "${TOMCAT_RUNNING:-0}" = "1" ]; then
  echo "✔ 跳过 Tomcat 启动（已在运行）"
else
  echo "▶ 启动 Tomcat（:${HTTP_PORT}）"
  if ! CATALINA_HOME="$TC_HOME" CATALINA_BASE="$BASE" "$CATALINA" start; then
    echo "❌ Tomcat 启动命令执行失败，查看 $BASE/logs/catalina.out"
    exit 1
  fi
  if wait_until 60 http_ok "http://127.0.0.1:$HTTP_PORT/"; then
    echo "✔ Tomcat 就绪"
  else
    echo "❌ Tomcat 启动超时（60s），最近日志："
    tail -n 20 "$BASE/logs/catalina.out" 2>/dev/null
    exit 1
  fi
fi

# ---------- 5) 端到端自检 ----------
FAIL=0
check() { # check <描述> <url>
  if http_ok "$2"; then echo "  ✔ $1"; else echo "  ✘ $1（$2）"; FAIL=1; fi
}
echo "▶ 自检："
check "首页"        "http://127.0.0.1:$HTTP_PORT/"
check "接口代理"    "http://127.0.0.1:$HTTP_PORT/api/jobs"
check "动效脚本"    "http://127.0.0.1:$HTTP_PORT/motion.js"
check "粒子脚本"    "http://127.0.0.1:$HTTP_PORT/plus-particles.js"
check "样式表"      "http://127.0.0.1:$HTTP_PORT/style.css"

if [ "$FAIL" = "0" ]; then
  echo "✅ 部署完成： http://localhost:$HTTP_PORT/"
  exit 0
fi
echo "⚠ 有检查项未通过，请查看上方 ✘ 项与 $BASE/logs/"
exit 1
