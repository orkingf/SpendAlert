# CloudBase 数据库清单

在上海地域的目标环境中创建以下文档数据库集合，并将
[`database-rules.json`](./database-rules.json) 的规则应用到每一个集合。网页和
Android 均不应获得集合直连权限。

| 集合 | 文档 ID | 必需索引 |
| --- | --- | --- |
| `members` | B 的 CloudBase UID | `active ASC` |
| `pairing_codes` | 加 pepper 后的配对码 SHA-256 | `createdBy ASC, usedAt ASC, createdAt DESC`；`expiresAt ASC` |
| `devices` | 服务端 UUID | `createdAt DESC`；`revokedAt ASC, lastSeenAt DESC` |
| `payment_events` | `SHA256(deviceId:eventId)` | `eventId ASC` 唯一；`deletedAt ASC, occurredAt DESC, eventId DESC`；`deviceId ASC, occurredAt DESC, eventId DESC`；`platform ASC, occurredAt DESC, eventId DESC`；`reviewStatus ASC, occurredAt DESC, eventId DESC`；`effective.eventType ASC, occurredAt DESC, eventId DESC` |
| `event_revisions` | 服务端 UUID | `eventId ASC, changedAt DESC` |
| `request_nonces` | 设备和 nonce 摘要的 SHA-256 | `expiresAt ASC` |

`request_nonces` 只保存摘要和过期时间。API 在成功登记新 nonce 后会顺带批量清理已
过期文档；也可在控制台增加每天一次的清理任务作为兜底。

在 `members` 中手工创建且只创建 B 的记录。文档 `_id` 与 `uid` 都使用 B 的
CloudBase UID：

```json
{
  "_id": "<B_UID>",
  "uid": "<B_UID>",
  "email": "b@example.com",
  "active": true
}
```

若不希望集合内保存邮箱，可以省略 `email`，但函数环境仍须配置 UID 白名单。

## 数据边界检查

部署测试环境后，在控制台抽查 `payment_events`。允许出现的业务字段只有结构化的
平台、类型、整数分金额、可空商户、时间、置信度、规则版本和摘要。以下字段一律
不应出现：`title`、`text`、`bigText`、`textLines`、`subText`、`raw`、`raw_text`、
`notification`、`chat`。

数据库安全规则必须保持拒绝所有客户端读写；云函数使用服务端身份访问，不受客户端
规则影响。
