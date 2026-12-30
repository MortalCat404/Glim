# 拾灵（Glim）

[English](README.md) · [使用指南](docs/user-guide.zh-CN.md) · [部署指南](docs/deployment.zh-CN.md) · [MCP 接入](docs/mcp-guide.md) · [参与贡献](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) · [报告安全问题](SECURITY.md)

拾灵是一款基于 Apache-2.0 许可、可自托管的团队视觉记忆库与受控视觉技法平台。收藏一段视频或动效，标出值得借鉴的两秒镜头，日后用中英文技法名或自然语言都能找回来；选好参考后，一键生成附带来源链接、借鉴维度与许可边界的提示词或 Markdown 规格书。

![拾灵全部灵感页中的动效封面](docs/assets/library-zh-dark.png)

- **采集与整理**：支持图片、视频、外部网址，以及代码 / 录屏 / 想法三入口创建 UI 动效。在私密收件箱里检查重复项、完整度进度条、实时预览与 AI 虚线标注建议（`J`/`K` 切换、`I`/`O` 入出点、`⌘↵` 保存并下一条）。
- **标注与检索**支持整份素材、局部区域与时间片段标注，内置受控双语视觉词表（6 大合集主题维度 / 11 个底层兼容枚举、232 个双语技法、262 组易混与关联对比、264 个交互示例及 UI 组件模式合集），配合零术语门槛检索（`⌘K`）、易混技法并排对比与实时 SSE 同步。
- **动效预览**在「全部灵感」和「发现」中默认展示静态封面。鼠标悬停 150 毫秒后，只播放当前卡片的动效，移开即停。
- **复用与回流**：内置面向 5 类目标的提示词编译器（含外部灵感护栏与纯文本 `.md` 规格书）、引用篮（支持 `?pick=` 权限过滤分享）、收藏与共享合集、**我的贡献（`/me`）** 引用统计与归档墓碑记录（`410`）。
- **权限与 Agent 治理**：0-SMTP 一次性邀请与密码重置、角色 × 空间 × 许可三维鉴权、交互式 OAuth 2.1 授权页（`/oauth/consent`）驱动 10 个 Remote MCP 工具与官方 `@glim/skill`，支持一键即时撤权；可选 AI 自动打标受 4 道保密红线约束，关闭 AI 时检索与提示词编译全部可用。

![拾灵素材详情抽屉与五目标提示词编译器](docs/assets/detail-zh-dark.png)

## 本地启动

准备 Node.js 24 和 pnpm 11.22.0，在仓库根目录任选一种方式启动。将示例管理员邮箱换成自己的邮箱，并在 30 分钟内私下打开一次性链接。无需 SMTP、Redis、GPU 或云账号。

### 不用 Docker

先启动允许本机连接的 PostgreSQL 17，并安装 FFmpeg 和 ffprobe。已有数据库时跳过 `createdb`。

```sh
pnpm install --frozen-lockfile
createdb -h 127.0.0.1 glim
export DATABASE_URL=postgresql://127.0.0.1:5432/glim
export APP_ORIGIN=http://glim.localhost:5173
export NODE_OPTIONS=--conditions=@glim/source
pnpm run dev:local
```

迁移结束后，在另一个终端使用相同的数据库地址和主站地址初始化首位管理员：

```sh
DATABASE_URL=postgresql://127.0.0.1:5432/glim APP_ORIGIN=http://glim.localhost:5173 \
  NODE_OPTIONS=--conditions=@glim/source pnpm --filter @glim/api bootstrap:admin --email admin@example.org
```

打开 [5173 端口的拾灵](http://glim.localhost:5173)。如需加载内置双语种子库（6 大主题维度、232 个技法、262 组关联、264 个交互示例与 UI 组件模式合集），在该终端导出指向已迁移数据库的 `DATABASE_URL` 并运行 `pnpm run db:seed`。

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

## 文档导航

- [使用指南](docs/user-guide.zh-CN.md)（[User guide](docs/user-guide.md)）— 5 分钟上手流程、角色职责、快捷键与提示词复用
- [部署指南](docs/deployment.zh-CN.md)（[English](docs/deployment.md)）— 本地开发、Docker Compose、HTTPS、跨站沙箱、对象存储与可选 AI
- [MCP 与 Agent Skill](docs/mcp-guide.md) — OAuth 2.1 授权、`register:mcp-client`、Codex / Claude / Cursor / Gemini CLI 接入与 10 个工具
- [安全模型](docs/security-model.md) · [备份、时间点恢复与告警](docs/backup-restore.md) · [变更日志](CHANGELOG.md)

[Apache-2.0 许可](LICENSE) · [第三方声明、沙箱 GSAP 与 Worker 镜像许可](NOTICE) — 商业二次分发预构建沙箱或 Worker 镜像前请先阅读 [NOTICE](NOTICE)。
