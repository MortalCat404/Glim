# 拾灵（Glim）

[English](README.md) · [参与贡献](CONTRIBUTING.md) · [安全报告](SECURITY.md)

拾灵是一款可自托管的团队视觉记忆库。团队成员可以从一段动效或一张图片出发，找到相关参考，理解其中的技法，再把想借鉴的细节整理成可追溯来源的提示词。

**Wave 0** 已提供工程骨架、依赖许可检查、PostgreSQL 和两个 Nginx 健康检查入口。应用界面、身份认证、媒体处理和交互动效沙箱将在后续阶段实现。当前访问根路径 `/` 会返回 404。

## 30 秒本地启动

在仓库根目录执行以下命令。需要 Docker Compose v2 或更高版本，首次下载镜像可能需要更长时间。默认使用本地存储，无需云账号或 AI 密钥。

```sh
cp -n deploy/.env.example deploy/.env
STORAGE_DRIVER=local docker compose -f deploy/docker-compose.yml up -d --wait
curl -fsS -H 'Host: glim.localhost' http://127.0.0.1:8080/healthz
curl -fsS -H 'Host: glim-sandbox.localhost' http://127.0.0.1:8080/healthz
```

两次请求都应输出 `ok`。命令中指定了 Host，即使本机无法解析这两个域名也能验证。执行 `docker compose -f deploy/docker-compose.yml down` 可停止服务并保留数据卷。

在 `deploy/.env` 中设置实例名 `APP_NAME`（默认 `Glim`）、主站地址 `APP_ORIGIN`、沙箱地址 `SANDBOX_ORIGIN` 和可选的 `WEBHOOK_*`。修改 `HTTP_PORT` 时请同步更新两个地址，修改数据库配置时请同步更新 `DATABASE_URL`。当前服务只使用站点地址、端口和数据库配置。端口仅绑定本机回环地址，示例账号和密码仅供本地开发。

## 产品设计

- **无需 AI 即可使用。** 受控的中英双语视觉词表将日常说法映射到具体技法。提示词编译器根据所选参考、节奏和使用限制组装提示词，整个过程无需调用模型。
- **AI 引擎可选。** 默认 `AI_ENGINE_MODE=DISABLED`。保密素材严禁发往云端模型。即使任务已经排队，素材改为保密后也必须中止处理。
- **邀请制与远程访问。** 管理员通过一次性链接邀请成员或重置密码，无需 SMTP。Remote MCP 使用 OAuth 2.1，分别授权读取、引用和收件箱写入。撤权后下一次请求立即失效。
- **双源动效沙箱。** 实时运行代码需要独立站点。单域部署时将 `SANDBOX_ORIGIN` 留空，后续界面将降级为录屏、缓动曲线和源码查看，停用代码执行。

## 四容器架构

| 服务 | 职责 | 当前状态 |
| --- | --- | --- |
| Nginx | 主站和沙箱双源入口，后续承载媒体网关 | Wave 0 已提供 |
| PostgreSQL 17 | 持久化数据，后续承载检索和任务队列，无需 Redis | Wave 0 已提供 |
| `glim-api` | Web API、权限判定、提示词编译和 Remote MCP | 规划中 |
| `glim-worker` | 媒体处理和可选的后台分析 | 规划中 |

Nginx 只读挂载 `glim_local_storage`，没有直接公开文件的路由。PostgreSQL 数据保存在 `glim_pg_data`。

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `apps/*` | 后续提供 Web、沙箱、API 和 Worker 应用 |
| `packages/*` | 后续提供 `@glim/*` 共享契约、数据库和业务逻辑 |
| `deploy/*` | Compose、Nginx 和环境变量示例 |
| `tests/*` | 后续提供权限矩阵和集成测试 |
| `scripts/*` | 依赖许可检查及其回归测试 |

拾灵采用 [Apache License 2.0](LICENSE)。第三方署名和 Worker 镜像许可说明见 [NOTICE](NOTICE)。如发现漏洞，请按[安全说明](SECURITY.md)私下报告。
