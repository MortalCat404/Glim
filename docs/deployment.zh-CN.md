# 部署拾灵

[English](deployment.md) · [使用指南](user-guide.zh-CN.md) · [备份与恢复](backup-restore.md) · [安全模型](security-model.md) · [MCP 接入](mcp-guide.md)

在仓库根目录操作，使用 Node.js 24 和 pnpm 11.22.0。首次部署可按 4 核、16 GB 内存规划，并为媒体、数据库、WAL 和 Nginx 缓存预留磁盘。PostgreSQL 17 同时承担后台队列，无需单独的身份服务或模型服务。

## 1. 不用 Docker 的本地开发

使用普通用户，安装带 `pg_trgm` 扩展的 PostgreSQL 17、FFmpeg 和 ffprobe。先启动 PostgreSQL，确保本地角色可以连接并执行迁移。以下命令假设操作系统用户名与数据库角色一致。数据库已存在时跳过创建步骤。

```sh
pnpm install --frozen-lockfile
createdb -h 127.0.0.1 glim
export DATABASE_URL=postgresql://127.0.0.1:5432/glim
export APP_ORIGIN=http://glim.localhost:5173
export NODE_OPTIONS=--conditions=@glim/source
pnpm run dev:local
```

启动脚本会连接已有数据库、执行迁移、按需构建沙箱，然后启动 API（3000）、Worker、Vite（5173）和独立预览服务（5174）。开发密钥与媒体保存在已忽略的 `.glim-local` 目录。源码解析条件让刚检出的项目无需预先生成各包的构建产物。

迁移完成后打开第二个终端，沿用相同的数据库和主站地址，将邮箱换成自己的邮箱。

```sh
DATABASE_URL=postgresql://127.0.0.1:5432/glim APP_ORIGIN=http://glim.localhost:5173 \
  NODE_OPTIONS=--conditions=@glim/source pnpm --filter @glim/api bootstrap:admin --email admin@example.org
```

请在 **30 分钟内**私下打开一次性链接，设置至少 10 个字符的密码，进入[发现页](http://glim.localhost:5173/discover)。无需 SMTP，也没有默认密码。不要把链接写入日志、工单或共享终端。后续邀请和重置密码通过管理页办理。按 Ctrl+C 停止开发服务。

## 2. 本地启动四个容器

在一次性开发环境中另开干净终端，准备 Docker Compose v2 和 OpenSSL。如 5432 已被占用，先停止占用端口的服务，或同步修改 `POSTGRES_PORT` 和宿主机使用的 `DATABASE_URL`。[开发覆盖文件](../deploy/docker-compose.dev.yml)为 PostgreSQL、API 和 Worker 统一设置公开密码 `local`。禁止用于共享实例或生产数据卷。

Compose [先逐个文件展开变量，再合并配置](https://docs.docker.com/reference/compose-file/interpolation/)。先在当前终端导出开发密码，基础文件才能通过必填检查。若只需 PostgreSQL 和 Nginx，导出后运行 `docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml up -d`。

```sh
pnpm install --frozen-lockfile
cp -n deploy/.env.example deploy/.env
export POSTGRES_PASSWORD=local
pnpm --filter @glim/sandbox build
VITE_SANDBOX_ORIGIN=http://glim-sandbox.localhost:8080 pnpm --filter @glim/web build
export AUTH_SECRET="$(openssl rand -hex 32)" API_UPSTREAM=api:3000 STORAGE_DRIVER=local
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml --profile full up -d --build --wait
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml --profile full exec api \
  node apps/api/dist/cli/bootstrap-admin.js --email admin@example.org
```

`full` 配置会启动 PostgreSQL、Nginx、负责迁移的 API 和 Worker。省略该配置只会启动 PostgreSQL 与 Nginx。Web 和沙箱在宿主机构建并以只读方式挂载，修改源码或预览地址后需重新构建。打开[主站](http://glim.localhost:8080)，检查 [API 健康状态](http://glim.localhost:8080/api/auth/ok)。如本机无法解析域名，将 `glim.localhost` 和 `glim-sandbox.localhost` 都指向回环地址。

重启时保留原有 `AUTH_SECRET` 以维持会话。运行 `docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml --profile full down` 停止服务，保留 `glim_pg_data` 和 `glim_local_storage`。两份数据卷都需要备份。部署其他环境前关闭此开发终端。

### 内置双语技法与示例库

完成迁移和管理员初始化后，导出指向目标数据库的 `DATABASE_URL`。从宿主机连接 Compose 时使用映射后的地址。先在测试库试用，在仓库根目录执行种子脚本以加载 232 个双语技法（按专题合集主题整合为 6 大活跃视觉维度；底层保留 11 个兼容枚举，无有效技法的历史维度在前端自动隐藏）、262 组关联、264 个交互示例（均采用 MIT 许可）与 UI 组件模式合集。

Web 构建产物已包含静态封面，兼容本次优化前后的内置示例。已有实例若要更新库中保存的 Canvas 代码，请先核对和备份本地改动。重新运行种子脚本可能覆盖这些示例的代码和元数据。

```sh
pnpm run db:seed
```

导入后在发现页核对技法及其关联关系。

## 生产部署

### PostgreSQL 与容器资源限制

[基础 Compose 配置](../deploy/docker-compose.yml)按 16 GB 内存、NVMe 磁盘的 PostgreSQL 17 主机设置。下列变量留空即可使用默认值。开发配置会替换整条 PostgreSQL 启动命令，小型虚拟机启动前请检查终端中是否还保留着生产环境的变量。

| 变量 | 生产环境 | 开发环境 |
| --- | --- | --- |
| `PG_SHM_SIZE` | 1g | 128m |
| `PG_SHARED_BUFFERS` | 3GB | 128MB |
| `PG_WORK_MEM` | 8MB | 4MB |
| `PG_MAINTENANCE_WORK_MEM` | 512MB | 64MB |
| `PG_RANDOM_PAGE_COST` | 1.1 | 4 |
| `PG_LOG_MIN_DURATION_MS` | 500 | -1（关闭） |

`PG_SHM_SIZE` 限制 PostgreSQL 容器的 `/dev/shm` 容量，供并行查询分配动态共享内存。它与 `PG_SHARED_BUFFERS` 分开设置。

估算工作内存时要考虑并发会话中的每次排序或哈希操作。慢查询日志已关闭绑定参数值的输出，请限制 SQL 日志的访问权限。API 启动时会执行 `0005_asset_search_indexes` 迁移。大型素材库应在切流前为两个部分索引预留创建时间。

四个服务均在异常退出后自动重启，手动停止后保持停机，且均配置了 Docker 健康检查：PostgreSQL 执行 `pg_isready`，Nginx 提供 `/healthz`，API 在回环端口 `3000` 提供校验数据库连通性的 `GET /healthz`（收到 `SIGTERM` 时主动中断在线 SSE 连接以优雅停机），Worker 定时校验数据库连通性并向 `/tmp/glim-worker.health` 写入心跳，同时在后台周期清理遗留的 `tmp-uploads/*` 临时上传对象、24 小时前的 `domain_events` 以及长期过期的会话/令牌/邀请/重置记录（保留 `audit_logs`、`agent_grants` 和已完成素材）。按 CPU 核数、内存、进程数排列，PostgreSQL 的上限为 3 / 8 GiB / 256，Nginx 为 1 / 512 MiB / 128，API 为 2 / 2 GiB / 128，Worker 为 2 / 4 GiB / 128。API 根文件系统只读，移除全部 Linux 权能并禁止提权，私有 `/tmp` 上限为 256 MiB。API 与 Worker 均输出脱敏后的单行 JSON 结构化日志（未捕获 500 错误携带 `requestId`，自动脱敏令牌、凭据与一次性链接）。使用本地存储时，确保 UID 10001 能写入媒体卷。

### 站点、凭据与存储

将仓库外的私有部署目录绝对路径导出为 `GLIM_SITE_DIR`。真实配置和证书放在版本库及镜像构建上下文之外。将 `$GLIM_SITE_DIR/.env` 权限设为 0600，或通过密钥管理服务注入。关闭命令跟踪，避免打印展开后的 Compose 配置。清理开发终端里可能覆盖部署参数的环境变量。

- **首次初始化之前**设置 `POSTGRES_DB`、`POSTGRES_USER` 和独立、高强度且可直接放入 URL 的 `POSTGRES_PASSWORD`。所有存储驱动都强制要求数据库密码，缺失或为空时 Compose 会拒绝启动，没有默认值。API 和 Worker 直接将其拼入连接 URI，运维工具的 `DATABASE_URL` 也需同步。曾用开发密码初始化的实例必须在 PostgreSQL 中轮换角色密码并更新所有客户端。
- 为 `AUTH_SECRET` 持久保存至少 32 个随机字符。可在受保护的配置流程中用 `openssl rand -hex 32` 分别生成各个密钥。设置 `API_UPSTREAM=api:3000`、`APP_ORIGIN=https://glim.example.com`、`SANDBOX_ORIGIN=https://glim-sandbox.example.net`，将示例域名替换为实际域名，末尾不带斜杠。
- PostgreSQL、API 与 Worker 均不直接暴露到公网。存储覆盖文件使用 [Compose 列表替换](https://docs.docker.com/reference/compose-file/merge/)，要求 **2.24.4 或更高版本**。它们移除 Nginx 的本地媒体挂载，仅向 API 与 Worker 注入存储凭据。未使用的服务商凭据留空。
- 存储桶保持私有。将读写、服务端复制和清理权限限制在临时上传与媒体前缀。浏览器跨域策略仅允许主站来源按签名要求携带内容类型和必要请求头执行 `PUT`。公网 HTTPS 端点供浏览器访问，匿名读取保持关闭。切换驱动前先备份并迁移已有对象，切换配置不会自动搬迁文件。

| 覆盖文件 | 部署环境中的配置 |
| --- | --- |
| [S3](../deploy/docker-compose.s3.yml) | `S3_ENDPOINT` 为浏览器可达的 HTTPS 地址，另需 `S3_REGION`、`S3_BUCKET`、`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`。`S3_INTERNAL_ENDPOINT` 留空时沿用公网地址。`S3_FORCE_PATH_STYLE` 默认 `false`。 |
| [Cloudflare R2](https://developers.cloudflare.com/r2/api/s3/api/) | 使用 S3 覆盖文件、账号对应的 S3 API 端点、`S3_REGION=auto` 和限定存储桶权限的密钥。按端点要求选择路径式访问。 |
| [阿里云 OSS](../deploy/docker-compose.aliyun-oss.yml) | 设置 `OSS_REGION`、`OSS_BUCKET`、`OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET`。`OSS_ENDPOINT` 用于浏览器公网直传，`OSS_INTERNAL_ENDPOINT` 走[同地域 VPC 内网](https://www.alibabacloud.com/help/en/oss/user-guide/regions-and-endpoints)。两个端点都使用 HTTPS。 |

API 依据内网端点为服务端读取签名。确认 Nginx、API 和 Worker 都能解析并访问该端点，且信任其证书。同地域 OSS 内网读取可避免这部分公网出流量，浏览器流量和其他服务费用仍取决于实际部署。

云存储必须支持按源对象 ETag 有条件地复制。接入时请验证，覆盖临时对象后，使用旧 ETag 复制应返回 HTTP 412。若检查文件时 GET 响应缺少 ETag，拾灵会再读取一次已复制的原件，核对 SHA-256。

在回环地址验证存储时，保留本地站点配置，通过进程环境变量补齐所选驱动参数。以下命令**二选一**，均沿用开发环境的 Nginx 配置。

```sh
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.s3.yml --profile full up -d
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.aliyun-oss.yml --profile full up -d
```

### HTTPS 和可选的动效预览

将 [nginx.prod.conf](../deploy/nginx/nginx.prod.conf) 复制到私有部署目录的 `$GLIM_SITE_DIR/site-nginx.conf`。替换两个示例站点名，保留 `${PARENT_FRAME_SRC}` 占位符和沙箱标记。挂载的 `start.sh` 会根据站点配置生成主站和沙箱的 CSP。把可信证书链与私钥放入 `$GLIM_SITE_DIR/tls/{app,sandbox}/{fullchain.pem,privkey.pem}`。增加第三份站点配置 `$GLIM_SITE_DIR/site.yml`，相对路径以第一份 Compose 文件为准，配置文件按容器内挂载目标替换。

```yaml
services:
  nginx:
    ports: ["443:443"]
    volumes:
      - "${GLIM_SITE_DIR:?Set the site directory}/site-nginx.conf:/etc/nginx/nginx.conf:ro"
      - "${GLIM_SITE_DIR:?Set the site directory}/tls:/etc/nginx/tls:ro"
```

沙箱必须使用**不同的可注册域名**。同一主域下的子域或不同端口均不满足要求。单站部署时修改下方的导出命令，将 `SANDBOX_ORIGIN` 和 `VITE_SANDBOX_ORIGIN` 都显式设为空，可以省略沙箱证书。启动脚本会移除标记的沙箱服务块，界面降级为静态查看。启用预览时，构建和运行阶段的沙箱地址需要一致。

确认主站 HTML 响应中的 `frame-src` 仅允许指定沙箱来源，禁用时为 `'none'`。沙箱站点仅允许 `/runner.html` 和 `/healthz`，验证 `/` 与 `/assets/test.js` 均直接返回 404，无重定向。

两套 Nginx 配置均对至少 1 KiB 的 HTML、CSS、JavaScript、JSON 和 SVG 响应启用 gzip。生产沙箱的 `/runner.html` 和主站的 `/seed-posters/` 静态封面采用 `public, max-age=3600, must-revalidate`，发布新版本后浏览器可能继续使用旧文件一小时。包括 `/media/` 在内的鉴权路径应保留 API 返回的缓存策略。

生产模板在两个 TLS 站点启用 HTTP/2。只有 `/assets/` 下文件名带内容指纹的静态资源使用一年期不可变缓存。每个 IP 的平均速率限制为认证每秒 5 次、上传 10 次、MCP 20 次，整个 `/api/` 每秒 60 次。突发请求超过缓冲额度后返回 HTTP 429。媒体请求单独排除。调整限额前先检查多人共用出口 IP 的情况；若前方部署了受信任的 CDN 或负载均衡器，请在 `site-nginx.conf` 中取消注释并按实际网段配置 `set_real_ip_from` / `real_ip_header`，避免所有用户共用代理 IP 触发限流。访问日志保持关闭，严重错误输出到标准错误流。

先按快速启动章节安装依赖。启动 OSS 时将 `STORAGE_OVERLAY` 改为 `deploy/docker-compose.aliyun-oss.yml`。替换示例域名和邮箱。最后一条命令仅在新实例的私有终端执行一次。

```sh
export VITE_SANDBOX_ORIGIN=https://glim-sandbox.example.net
pnpm --filter @glim/sandbox build
pnpm --filter @glim/web build
export STORAGE_OVERLAY=deploy/docker-compose.s3.yml
docker compose --env-file "$GLIM_SITE_DIR/.env" -f deploy/docker-compose.yml \
  -f "$STORAGE_OVERLAY" -f "$GLIM_SITE_DIR/site.yml" --profile full up -d --build --wait
docker compose --env-file "$GLIM_SITE_DIR/.env" -f deploy/docker-compose.yml \
  -f "$STORAGE_OVERLAY" -f "$GLIM_SITE_DIR/site.yml" --profile full exec api \
  node apps/api/dist/cli/bootstrap-admin.js --email admin@example.org
```

生产环境使用本地磁盘时，设置 `STORAGE_DRIVER=local`，从两条 Compose 命令中移除存储覆盖文件，保留 Nginx 只读媒体卷。健康检查端口仅绑定回环地址。提前续签证书，核对 TLS 1.2/1.3、HSTS 对子域的影响、API 健康状态、私有上传与预览。确认外部访问 `/_internal/` 会被拒绝，退出登录后即使携带旧 ETag 也无法读取媒体。外层代理同样关闭请求 URL 日志。切流前完成[恢复演练](backup-restore.md)。

### 可选 AI

测试内网的 `SELF_HOSTED` 服务前，在 API 设置 `AI_SELF_HOSTED_ALLOWED_HOSTS` 并重建该容器。多个主机名或 `主机:端口` 用英文逗号分隔，例如 `ollama.internal:11434,127.0.0.1:11434`。只写主机名或 IPv6 地址（如 `::1`）会允许所有端口。建议指定端口，例如 `[::1]:11434`。回环地址指向 API 容器自身。留空时禁止探测内网。该配置只影响 `POST /api/v1/admin/ai/test`，云端测试始终要求公网 HTTPS，Worker 推理仍沿用独立的网络限制。

数据库中的初始模式为 `DISABLED`。保存模型凭据前，给 API 和 Worker 注入同一个持久化 `MASTER_ENCRYPTION_KEY`，至少 32 个字符，单独安全备份。在管理页保存的模型配置写入 PostgreSQL，仅修改示例中的 `AI_ENGINE_*` 环境变量不会启用标签建议。

公网 HTTPS 模型使用 `CLOUD_API`，Worker 可达的自有端点使用 `SELF_HOSTED`。填写支持结构化输出且兼容 OpenAI 接口的视觉模型、基础地址和可选密钥。URL 中不要放凭据。密钥经 HKDF-SHA256 派生的密钥和 AES-256-GCM 加密保存。先用非保密图片验证，人工复核后再确认建议。详见[四次资格检查](security-model.md#optional-ai)。

### 分发 Worker 镜像

拾灵源码采用 Apache-2.0。Worker 通过独立进程调用 Debian 的 FFmpeg 和 ffprobe。[FFmpeg 的实际构建](https://ffmpeg.org/legal.html)可能包含 GPL 组件。分发镜像前核对 `ffmpeg -buildconf`，记录各组件准确版本，保留适用的声明、许可证、对应源码、补丁和构建说明。不要分发启用了 nonfree 的构建。采用 Apache-2.0 的 sharp 动态加载 LGPL-3.0-or-later 的 libvips，须保留替换权并按要求提供源码。发布前请阅读 [NOTICE](../NOTICE)。
