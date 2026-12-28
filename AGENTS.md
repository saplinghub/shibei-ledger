# 工作约定

- 每解决一个问题并通过必要验证，立即按模块分别提交并逐次推送，不等待多项改动累积，也不等待用户再次提醒。
- 验证失败或推送失败时保留进度并报告，不宣称已完成；修复后重试，不关闭证书验证。
- 不调用子代理，检查、修改与验证由主助手完成。
- 不执行会写入真实数据库的集成测试、迁移或 seed，不提交真实凭据。

# 全局规则（YG 设定，所有仓库生效）

- **敏感信息零入库**：密码、密钥、Token、数据库连接串、URL、IP、腾讯云 SecretId/SecretKey/COS 凭据、证书与私钥一律不提交。本地配置只放已忽略的 `.env` / `.env.local`，示例文件只写占位符；全局 `pre-commit` 与 GitHub Push Protection 会双重拦截，禁止使用 `--no-verify` 绕过。
- **仅允许小版本更新**：版本号遵循 `vMAJOR.MINOR.PATCH`，每次更新只允许同 `MAJOR.MINOR` 下 patch +1；未经用户明确允许，禁止中版本（minor）、大版本（major）、跳号、降级及重打标签。用户授权时在命令前加 `YG_ALLOW_MINOR_VERSION=1`、`YG_ALLOW_MAJOR_VERSION=1` 或 `YG_ALLOW_VERSION_BUMP=1`。
- **腾讯云生产保护**：当前项目部署在腾讯云服务器（Docker + PostgreSQL + COS），严禁对生产库执行写入型集成测试、迁移或 seed；部署变更先备份、保留回滚路径；不关闭 TLS/证书校验；生产 IP、域名、COS bucket、内部网络信息只存服务器环境，不写入仓库与日志。
- **提交与验证**：每解决一个问题并通过必要验证（`npm run typecheck`、`npm test`、`npm run build`）后按模块单独提交并逐次推送，不累积多项改动；验证或推送失败保留进度并报告，修复后重试，不宣称已完成。
