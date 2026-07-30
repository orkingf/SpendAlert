# 消费提醒

面向固定 A/B 两人的 OPPO 消费通知共享 MVP。A 的 Android 应用只监听微信与支付宝
的支付类系统通知，在本地加密排队；CloudBase 只接收结构化账目；B 通过邮箱验证码
登录响应式网页查看、审核和管理设备。

它是辅助记账与准实时提醒工具，不替代支付宝、微信官方账单。

## 已实现

- Android 10+ Kotlin/Compose 应用：知情同意、通知使用权、OPPO 后台设置指引、设备
  配对、暂停/恢复、Room 队列、AES-GCM 加密、Keystore P-256 签名、WorkManager
  唯一消费者与 15 分钟健康任务、7 天原文清理、显式脱敏诊断导出。
- 微信/支付宝版本化解析器：支付、退款、收款、金额最低条件、安全的微信渠道/标题
  门槛、低置信“疑似”和无法可靠识别时的空商户策略。
- TypeScript CloudBase API：单次 10 分钟配对码、签名/时间窗/nonce 校验、UUIDv7
  幂等、近邻可能重复标记、游标查询、汇总、设备撤销，以及带审计记录的修改与删除。
- Vue 3 B 端：邮箱验证码登录、今日/月度汇总、筛选分页、疑似审核修正、设备健康、
  重命名/撤销和移动端布局。
- OpenAPI 3.1 共同契约、内存集成测试、部署清单和 OPPO 三天现场验收表。

## 安全不变量

- 非微信/支付宝包在监听回调入口即丢弃，不落库。
- Room 仅明文保存状态和结构化非敏感字段；完整待传载荷与原文使用 Keystore
  AES-GCM 加密。
- 上传模型和后端递归校验都拒绝通知原文字段；云端日志不记录正文、金额、商户或
  邮箱。
- 网页和 Android 都不能直连业务集合；集合客户端规则全部拒绝。
- 设备私钥不可导出，服务器只保存 P-256 公钥。修改、忽略和删除都有审计记录。

## 仓库结构

```text
android/                 Android APK
backend/                 CloudBase TypeScript 云函数
web/                     Vue 3 查看端
contracts/openapi.yaml   共同 API 契约
infra/                   集合、索引与安全规则
docs/                    部署和真机验收
```

## 开发

```powershell
pnpm install
pnpm test
pnpm typecheck
pnpm build
```

网页可用 `.env` 中的 `VITE_DEMO_MODE=true` 离线预览交互：

```powershell
pnpm dev:web
```

Android 需要 JDK 17 和 Android SDK 36：

```powershell
Set-Location android
.\gradlew.bat test
.\gradlew.bat assembleDebug
```

完整环境、安全域名、双函数路由、静态托管和发布签名步骤见
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)，真机验收见
[`docs/OPPO_FIELD_TEST.md`](docs/OPPO_FIELD_TEST.md)。
