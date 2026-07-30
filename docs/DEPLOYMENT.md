# 部署手册

本项目需要部署者提供 CloudBase 环境 ID、B 的邮箱/UID、自定义域名和 Android
发布签名。仓库只保留占位配置，不保存这些值或任何密钥。

## 1. 本地构建

需要 Node.js 20+、pnpm 11+、JDK 17 和 Android SDK 36。

```powershell
pnpm install
pnpm test
pnpm typecheck
pnpm build
```

后端产物位于 `backend/dist`，网页产物位于 `web/dist`。

## 2. CloudBase 上海环境

1. 在上海地域创建 CloudBase 环境。
2. 开通文档数据库、身份认证、静态网站托管和云函数。
3. 按 `infra/collections-and-indexes.md` 创建集合、索引，并对所有集合应用
   `infra/database-rules.json`。
4. 在身份认证中启用邮箱验证码，只预先创建 B 的账号，关闭匿名登录和自动注册。
5. 按数据库清单在 `members` 集合创建 B 的唯一启用记录；函数会同时校验成员记录
   和环境变量白名单。
6. 复制 `cloudbaserc.example.json` 为被 `.gitignore` 排除的 `cloudbaserc.json`，
   写入真实环境 ID。
7. 在两个函数的运行环境中安全设置：

   - `ALLOWED_VIEWER_UIDS`：B 的 CloudBase UID；建议以此为主。
   - `ALLOWED_VIEWER_EMAILS`：B 的邮箱，多个值用逗号分隔；作为 UID 的辅助校验。
   - `ALLOWED_ORIGIN`：B 端网页的唯一 HTTPS Origin，不带末尾 `/`。
   - `PAIRING_CODE_PEPPER`：至少 32 字节的随机值，两个函数必须相同。

不要把这些值写回仓库。

```powershell
Copy-Item cloudbaserc.example.json cloudbaserc.json
pnpm build
tcb login
tcb fn deploy --all
```

## 3. HTTP 访问服务

将相同构建产物部署为两个普通事件函数，是为了让查看者鉴权与设备签名鉴权互不干扰。
在同一个已备案 HTTPS 自定义域名下配置两条资源：

| 外部前缀 | 函数 | CloudBase HTTP 鉴权 | 路径透传 |
| --- | --- | --- | --- |
| `/viewer-api` | `consume-viewer-api` | 开启 | 关闭 |
| `/device-api` | `consume-device-api` | 关闭 | 关闭 |

关闭路径透传后，请求
`/viewer-api/api/v1/summary` 或 `/device-api/api/v1/devices/pair` 到达函数时，
`event.path` 都是 `/api/v1/...`。

`viewer-api` 的 CloudBase HTTP 鉴权必须开启。网关验证网页携带的
`Authorization: Bearer <accessToken>`，并把登录用户上下文传给函数；函数随后再用
UID/邮箱白名单做第二层限制。`device-api` 必须保持公开，具体请求由一次性配对码或
设备 P-256 签名保护。

部署后先检查：

```text
GET https://<domain>/device-api/api/v1/health
GET https://<domain>/viewer-api/api/v1/health
```

## 4. 网页

从 `.env.example` 创建本机 `.env`，不要提交：

```dotenv
VITE_CLOUDBASE_ENV_ID=<环境 ID>
VITE_CLOUDBASE_REGION=ap-shanghai
VITE_CLOUDBASE_PUBLISHABLE_KEY=<浏览器可公开的 Publishable Key>
VITE_API_BASE_URL=https://<domain>/viewer-api
VITE_PUBLIC_URL=https://<网页域名>
VITE_DEMO_MODE=false
```

`Publishable Key` 只能是浏览器侧匿名权限密钥，不能使用 API Key 或腾讯云 SecretKey。
把网页域名加入 CloudBase 身份认证的安全域名，然后构建和上传：

```powershell
pnpm --filter @consume-reminder/web build
tcb hosting deploy web/dist / -e <环境 ID>
```

为 SPA 配置未知路径回退到 `/index.html`。用非 B 邮箱实际登录一次，确认 API 返回
`viewer_unauthorized`。

## 5. Android 发布签名与 API

在 `android/gradle.properties` 的本机副本、用户级 Gradle 属性或命令行传入：

```text
CONSUME_API_BASE_URL=https://<domain>/device-api
```

在 `android/keystore.properties` 写入以下内容；该文件和签名库都已被忽略：

```properties
storeFile=C:/secure/location/consume-reminder-release.jks
storePassword=<secret>
keyAlias=consume-reminder
keyPassword=<secret>
```

然后执行：

```powershell
Set-Location android
.\gradlew.bat test
.\gradlew.bat assembleRelease -PCONSUME_API_BASE_URL=https://<domain>/device-api
```

发布任务在找不到 `keystore.properties` 时会主动失败，避免误交付未签名 APK。输出位于
`android/app/build/outputs/apk/release/`。用 `apksigner verify --verbose` 校验签名，
再通过受控渠道安装到 A 的 OPPO 手机。

## 6. 上线门槛

先部署独立测试环境，完成 `docs/OPPO_FIELD_TEST.md`。抓包、云日志和数据库抽查必须
证明没有通知原文进入云端。确认后再用新的正式环境、正式域名、正式 pepper 和正式
签名重建，测试环境数据与密钥不要复用。
