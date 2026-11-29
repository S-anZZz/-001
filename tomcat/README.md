# 本地 Tomcat 部署

本项目前端是静态页面、后端是 Node 服务，因此本地用 **Tomcat 作为统一入口**：
Tomcat 负责托管前端页面，并把 `/api/*`、`/uploads/*` 反向代理到本机 3000 端口的 Node 后端。
浏览器只需要访问 **http://localhost:8081/**，前端代码无需改动任何接口地址。

```
浏览器 ──> Tomcat :8081 ──┬─ 静态资源（index.html / app.js / motion.js / plus-particles.js / style.css）
                          └─ /api/*、/uploads/*  ──代理──> Node :3000 ──> MySQL :3306
```

## 目录结构

```
tomcat/                 启动脚本与说明
tomcat-base/            自定义 CATALINA_BASE（不入库，首次运行自动生成）
  ├── conf/             从 Tomcat 复制来的配置（HTTP 8081 / 关闭 8015）
  ├── logs/             Tomcat 与 Node 日志
  ├── webapps/ROOT/     前端页面 + WEB-INF（含代理 Servlet）
  └── work/ temp/
```

## 部署步骤（已在本机执行过一次）

1. 备份并准备独立运行目录，避免污染 Homebrew 安装的 Tomcat 默认应用：

   ```bash
   mkdir -p tomcat-base/{conf,logs,temp,webapps,work}
   cp -R /opt/homebrew/opt/tomcat@9/libexec/conf/. tomcat-base/conf/
   ```

2. 把前端页面复制进 `tomcat-base/webapps/ROOT/`：

   ```bash
   mkdir -p tomcat-base/webapps/ROOT/WEB-INF/classes
   cp -R public/. tomcat-base/webapps/ROOT/
   ```

3. 编译反向代理 Servlet（`tomcat-base/src/ProxyServlet.java`）：

   ```bash
   javac -encoding UTF-8 \
     -cp /opt/homebrew/opt/tomcat@9/libexec/lib/servlet-api.jar \
     -d tomcat-base/webapps/ROOT/WEB-INF/classes \
     tomcat-base/src/ProxyServlet.java
   ```

4. `tomcat-base/webapps/ROOT/WEB-INF/web.xml` 中把 `/api/*` 与 `/uploads/*` 映射到该 Servlet。

5. 启动：

   ```bash
   ./tomcat/start.sh     # 同步前端 → 启动 Node(3000) + Tomcat(8081) → 自检
   ./tomcat/stop.sh      # 停止（带超时，不会卡住）
   ```

## 脚本行为说明（2026-11 修订）

`start.sh` 现在做了五件事，**都可以重复执行**（幂等）：

| 步骤 | 行为 | 失败时 |
| --- | --- | --- |
| 1. 端口检查 | 8081 已被**别的**进程占用（且 8015 无监听）时直接报错退出，避免误启 | 退出码 1 + 提示 |
| 2. MySQL 探测 | 3306 不通则给出 `brew services start mysql` 提示 | 退出码 1 |
| 3. **同步静态文件** | `rsync -a --delete --exclude WEB-INF public/ → webapps/ROOT/` | 退出码 1 |
| 4. 启动 Node | 已有 `/healthz` 200 则跳过；否则 `nohup` 后台启动，等待最多 20s | 打印 node.log 尾部 |
| 5. 启动 Tomcat | 已在运行则跳过；否则 `catalina start`，等待最多 60s | 打印 catalina.out 尾部 |

最后统一自检并输出结论：

```
✔ 首页 / ✔ 接口代理 / ✔ 动效脚本 / ✔ 粒子脚本 / ✔ 样式表
✅ 部署完成： http://localhost:8081/
```

### 修订前后对比

| 问题 | 旧版 | 新版 |
| --- | --- | --- |
| 前端更新后 8081 还是旧页面 | 需手动 `cp -R public/. webapps/ROOT/` | 启动时自动 rsync 同步 |
| 等待就绪无限轮询、终端卡死 | 固定 20 次循环且无退出码判断 | 全部带秒级上限（20s / 60s） |
| `set -e` 让某个探测失败就整体退出 | 有 | 改为显式判断，只有真错误才退出 |
| macOS 无 `setsid` 导致 Node 静默不启动 | 未处理 | 用 `nohup ... &` + pid 文件 |
| `stop.sh` 可能长时间不返回 | 有 | `catalina stop 10 -force` + 端口兜底 kill |

`stop.sh` 的顺序是：先 `catalina stop 10 -force`，再按 `node.pid` 停 Node，pid 文件失效时按 3000 端口兜底，最后确认 8015 端口已释放。

> 注意：脚本里的变量后面紧接中文时必须写成 `${VAR}`，否则 bash 会把中文字节当成变量名的一部分（报 `unbound variable`）。新版已经全部改成花括号形式。

## 验证清单

| 检查 | 地址 |
| --- | --- |
| 首页 | http://localhost:8081/ |
| 静态资源 | http://localhost:8081/style.css 、/app.js 、/motion.js |
| 接口代理 | http://localhost:8081/api/jobs |
| 登录（含 Cookie） | 页面登录后台验证 |

## 说明

- Tomcat 自身无法执行 Node 代码，所以这里用「Tomcat 托管前端 + 反向代理后端」的方式落地；
  如果后续把后端改写为 Servlet/JSP，这个代理层可以直接删掉。
- 反向代理会透传 `Cookie`、`Authorization`、`Content-Type` 等关键请求头，因此登录态与附件鉴权在 8081 端口下同样有效。
- 端口可在 `tomcat-base/conf/server.xml` 修改；后端地址可通过 `-Dbackend.url=http://127.0.0.1:3000` 覆盖。
