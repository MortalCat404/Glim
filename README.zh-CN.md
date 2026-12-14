# 拾灵（Glim）

[English](README.md) · [部署指南](docs/deployment.zh-CN.md) · [参与贡献](CONTRIBUTING.md) · [报告安全问题](SECURITY.md)

拾灵是可自托管的团队视觉参考库。收藏一段视频，标出值得借鉴的两秒镜头，日后就能用中英文技法名找回来。选好参考后，可以生成附带来源和使用限制的提示词或 Markdown 说明。

- **采集**图片、视频和网址，也可以用代码、录屏或文字想法创建 UI 动效。在个人收件箱中检查重复项、预览和标注建议。
- **标注与检索**整份素材、局部区域或时间片段。通过双语受控词表、组合筛选和实时更新找到需要的参考。
- **复用**合集和参考篮，明确要借鉴与避开的细节，登记引用，查阅已归档素材的记录。
- **管理权限**，按角色、空间和许可控制访问。十个 Remote MCP 工具按 OAuth 授权，随时可撤销。AI 标签建议可选，检索和提示词编译无需模型。

## 本地启动

准备 Node.js 24 和 pnpm 11.22.0，在仓库根目录选择一种方式。将示例管理员邮箱换成自己的邮箱，在 30 分钟内私下打开一次性链接。无需 SMTP、GPU 或云账号。

### 不用 Docker

先启动允许本机连接的 PostgreSQL 17，安装 FFmpeg 和 ffprobe。已有数据库时跳过 `createdb`。

```sh
pnpm install --frozen-lockfile
createdb -h 127.0.0.1 glim
export DATABASE_URL=postgresql://127.0.0.1:5432/glim
export APP_ORIGIN=http://glim.localhost:5173
export NODE_OPTIONS=--conditions=@glim/source
pnpm run dev:local
```

迁移结束后，在另一个终端使用相同的数据库地址和主站地址。

```sh
DATABASE_URL=postgresql://127.0.0.1:5432/glim APP_ORIGIN=http://glim.localhost:5173 \
  NODE_OPTIONS=--conditions=@glim/source pnpm --filter @glim/api bootstrap:admin --email admin@example.org
```

打开 [5173 端口的拾灵](http://glim.localhost:5173)。如需加载 Wave 3 双语技法库，在该终端导出指向已迁移数据库的 `DATABASE_URL`，运行 `(cd packages/db && pnpm run db:seed)`。

### 四容器与本地媒体存储

使用 Docker Compose v2，在新终端运行。示例数据库和临时生成的会话密钥仅用于本地体验。

```sh
pnpm install --frozen-lockfile
cp -n deploy/.env.example deploy/.env
pnpm --filter @glim/sandbox build
VITE_SANDBOX_ORIGIN=http://glim-sandbox.localhost:8080 pnpm --filter @glim/web build
export POSTGRES_PASSWORD="$(openssl rand -hex 24)" AUTH_SECRET="$(openssl rand -hex 32)" API_UPSTREAM=api:3000 STORAGE_DRIVER=local
docker compose -f deploy/docker-compose.yml --profile full up -d --build --wait
docker compose -f deploy/docker-compose.yml --profile full exec api \
  node apps/api/dist/cli/bootstrap-admin.js --email admin@example.org
```

打开 [8080 端口的拾灵](http://glim.localhost:8080)。持久密钥、HTTPS、跨站沙箱、S3、R2 和阿里云 OSS 配置见[部署指南](docs/deployment.zh-CN.md)。

## 架构

```mermaid
flowchart LR
  Web[React SPA] --> N[Nginx]
  MCP[MCP] --> N
  N --> API[Hono API]
  API --> PG[(PostgreSQL 17 + pg-boss)]
  W[Worker] --> PG
  API --> S[(Local / S3 / OSS)]
  W --> S
  N -->|X-Accel-Redirect| S
  W -.-> AI[AI]
```

Nginx 提供 Web 静态资源和可选的跨站沙箱。每次读取媒体前，API 都会校验权限。PostgreSQL 负责检索、审计记录和后台任务队列。

[备份、时间点恢复与告警](docs/backup-restore.md) · [安全模型](docs/security-model.md) · [MCP 与 Agent Skill](docs/mcp-guide.md) · [英文部署指南](docs/deployment.md)

[Apache-2.0 许可](LICENSE) · [第三方声明及 Worker 镜像许可](NOTICE)
