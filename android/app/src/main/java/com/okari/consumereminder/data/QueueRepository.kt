package com.okari.consumereminder.data

import com.okari.consumereminder.crypto.CryptoManager
import com.okari.consumereminder.crypto.DeviceSigner
import com.okari.consumereminder.crypto.EncryptedBlob
import com.okari.consumereminder.model.LocalNotificationRaw
import com.okari.consumereminder.model.NotificationSnapshot
import com.okari.consumereminder.model.PaymentEventUpload
import com.okari.consumereminder.model.StoredPayload
import com.okari.consumereminder.parser.PaymentParser
import com.okari.consumereminder.sync.SyncScheduler
import com.okari.consumereminder.util.UuidV7
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.time.Instant
import java.time.temporal.ChronoUnit

class QueueRepository(
    private val dao: QueueDao,
    private val preferences: AppPreferences,
    private val parser: PaymentParser,
    private val crypto: CryptoManager,
    private val signer: DeviceSigner,
    private val scheduler: SyncScheduler,
) {
    private val json = Json {
        encodeDefaults = true
        explicitNulls = true
        ignoreUnknownKeys = true
    }
    private val queueMutex = Mutex()

    val recent: Flow<List<LocalQueueItem>> = dao.observeRecent().map { entities ->
        entities.mapNotNull { entity ->
            runCatching {
                val upload = decrypt(entity).upload
                LocalQueueItem(
                    eventId = entity.eventId,
                    occurredAt = upload.occurredAt,
                    platform = upload.platform,
                    eventType = upload.eventType,
                    amountFen = upload.amountFen,
                    confidence = upload.confidence,
                    state = entity.state,
                )
            }.getOrNull()
        }
    }
    val pendingCount: Flow<Int> = dao.observePendingCount()

    suspend fun capture(snapshot: NotificationSnapshot): Boolean = queueMutex.withLock {
        if (!preferences.consentAccepted || preferences.paused) return@withLock false
        val parsed = parser.parse(snapshot) ?: return@withLock false
        val sourceDigest = signer.localDigest(snapshot.notificationKey)
        val existing = dao.findBySourceKeyDigest(sourceDigest)
        if (existing?.state == QueueState.UPLOADED.name) return@withLock false

        val eventId = existing?.eventId ?: UuidV7.generate(snapshot.postedAt)
        val upload = PaymentEventUpload(
            eventId = eventId,
            platform = parsed.platform,
            eventType = parsed.eventType,
            amountFen = parsed.amountFen,
            merchant = parsed.merchant,
            occurredAt = Instant.ofEpochMilli(snapshot.postedAt).toString(),
            confidence = parsed.confidence,
            parserVersion = PaymentParser.VERSION,
            contentDigest = signer.localDigest(snapshot.combinedText),
            sourceKeyDigest = sourceDigest,
        )
        val payload = StoredPayload(
            upload = upload,
            raw = LocalNotificationRaw(
                title = snapshot.title,
                text = snapshot.text,
                bigText = snapshot.bigText,
                subText = snapshot.subText,
                textLines = snapshot.textLines,
                channelId = snapshot.channelId,
            ),
        )
        val encrypted = encrypt(eventId, payload)
        val entity = QueueEntity(
            eventId = eventId,
            sourceKeyDigest = sourceDigest,
            capturedAt = snapshot.postedAt,
            state = QueueState.PENDING.name,
            encryptedPayload = encrypted.ciphertext,
            payloadIv = encrypted.iv,
            attemptCount = existing?.attemptCount ?: 0,
            lastErrorCode = null,
            uploadedAt = null,
        )
        if (existing == null) dao.insert(entity) else dao.update(entity)
        preferences.lastCaptureAt = upload.occurredAt
        scheduler.enqueueSync()
        return@withLock true
    }

    suspend fun <T> withQueueLock(block: suspend () -> T): T =
        queueMutex.withLock { block() }

    suspend fun pending(limit: Int = 50): List<Pair<QueueEntity, StoredPayload>> =
        dao.pending(limit).map { entity -> entity to decrypt(entity) }

    suspend fun pendingCountNow(): Int = dao.pendingCount()

    suspend fun markUploaded(eventIds: List<String>) {
        if (eventIds.isNotEmpty()) dao.markUploaded(eventIds, System.currentTimeMillis())
    }

    suspend fun markFailed(eventIds: List<String>, errorCode: String) {
        if (eventIds.isNotEmpty()) dao.markFailed(eventIds, errorCode)
        preferences.lastErrorCode = errorCode
    }

    suspend fun cleanupUploadedRaw() {
        val cutoff = System.currentTimeMillis() - ChronoUnit.DAYS.duration.multipliedBy(7).toMillis()
        dao.uploadedBefore(cutoff).forEach { entity ->
            val payload = decrypt(entity)
            if (payload.raw != null) {
                val encrypted = encrypt(entity.eventId, payload.copy(raw = null))
                dao.update(
                    entity.copy(
                        encryptedPayload = encrypted.ciphertext,
                        payloadIv = encrypted.iv,
                    ),
                )
            }
        }
    }

    suspend fun delete(eventId: String) = queueMutex.withLock {
        dao.delete(eventId)
    }

    suspend fun diagnosticText(eventId: String): String? {
        val entity = dao.findByEventId(eventId) ?: return null
        val payload = decrypt(entity)
        val raw = payload.raw ?: return "该通知原文已按 7 天保留策略清除。"
        return buildString {
            appendLine("消费提醒 · 用户主动导出的脱敏诊断样本")
            appendLine("平台：${payload.upload.platform}")
            appendLine("类型：${payload.upload.eventType}")
            appendLine("置信度：${payload.upload.confidence}")
            appendLine("解析版本：${payload.upload.parserVersion}")
            appendLine("标题：${sanitize(raw.title)}")
            appendLine("正文：${sanitize(raw.text)}")
            if (raw.bigText.isNotBlank()) appendLine("长正文：${sanitize(raw.bigText)}")
            if (raw.subText.isNotBlank()) appendLine("副标题：${sanitize(raw.subText)}")
            if (raw.textLines.isNotEmpty()) {
                appendLine("文本行：${raw.textLines.joinToString(" | ") { sanitize(it) }}")
            }
            appendLine("通知渠道：${sanitize(raw.channelId)}")
            append("请在发送前再次检查是否含姓名、账号或其他隐私。")
        }
    }

    private fun sanitize(value: String): String = value
        .replace(
            Regex(
                """(?:(?:人民币|RMB|CNY|￥|¥)\s*\d+(?:\.\d{1,2})?\s*(?:元|人民币)?|\d+(?:\.\d{1,2})?\s*(?:元|人民币))""",
                RegexOption.IGNORE_CASE,
            ),
            "[金额已隐藏]",
        )
        .replace(
            Regex("""((?:商户|收款方|付款给|交易对象)\s*[:：]?\s*)[^，,。；;\n]{1,40}""")
        ) { match -> "${match.groupValues[1]}[名称已隐藏]" }
        .replace(Regex("""[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}"""), "[邮箱已隐藏]")
        .replace(Regex("""(?<!\d)1\d{10}(?!\d)"""), "[手机号已隐藏]")
        .replace(Regex("""(?<!\d)\d{12,}(?!\d)"""), "[长账号已隐藏]")

    private fun encrypt(eventId: String, payload: StoredPayload): EncryptedBlob =
        crypto.encrypt(
            json.encodeToString(payload).toByteArray(Charsets.UTF_8),
            eventId.toByteArray(Charsets.UTF_8),
        )

    private fun decrypt(entity: QueueEntity): StoredPayload {
        val bytes = crypto.decrypt(
            EncryptedBlob(entity.encryptedPayload, entity.payloadIv),
            entity.eventId.toByteArray(Charsets.UTF_8),
        )
        return json.decodeFromString(bytes.toString(Charsets.UTF_8))
    }
}
