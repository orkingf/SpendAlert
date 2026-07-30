package com.okari.consumereminder.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
enum class Platform {
    @SerialName("alipay")
    ALIPAY,

    @SerialName("wechat")
    WECHAT,
}

@Serializable
enum class EventType {
    @SerialName("payment")
    PAYMENT,

    @SerialName("refund")
    REFUND,

    @SerialName("income")
    INCOME,
}

@Serializable
enum class Confidence {
    @SerialName("high")
    HIGH,

    @SerialName("medium")
    MEDIUM,

    @SerialName("low")
    LOW,
}

@Serializable
data class PaymentEventUpload(
    @SerialName("event_id") val eventId: String,
    val platform: Platform,
    @SerialName("event_type") val eventType: EventType,
    @SerialName("amount_fen") val amountFen: Long,
    val currency: String = "CNY",
    val merchant: String?,
    @SerialName("occurred_at") val occurredAt: String,
    val confidence: Confidence,
    @SerialName("parser_version") val parserVersion: String,
    @SerialName("content_digest") val contentDigest: String,
    @SerialName("source_key_digest") val sourceKeyDigest: String,
)

@Serializable
data class StoredPayload(
    val upload: PaymentEventUpload,
    val raw: LocalNotificationRaw?,
)

@Serializable
data class LocalNotificationRaw(
    val title: String,
    val text: String,
    val bigText: String,
    val subText: String,
    val textLines: List<String>,
    val channelId: String,
)

data class NotificationSnapshot(
    val packageName: String,
    val notificationKey: String,
    val postedAt: Long,
    val title: String,
    val text: String,
    val bigText: String,
    val subText: String,
    val textLines: List<String>,
    val channelId: String,
) {
    val combinedText: String
        get() = buildList {
            add(title)
            add(text)
            add(bigText)
            add(subText)
            addAll(textLines)
        }.filter { it.isNotBlank() }.distinct().joinToString(" ")
}

data class ParsedPayment(
    val platform: Platform,
    val eventType: EventType,
    val amountFen: Long,
    val merchant: String?,
    val confidence: Confidence,
)

@Serializable
data class BatchUploadRequest(val events: List<PaymentEventUpload>)

@Serializable
data class BatchUploadResponse(
    val accepted: List<String> = emptyList(),
    val duplicates: List<String> = emptyList(),
)

@Serializable
data class PairDeviceRequest(
    @SerialName("pairing_code") val pairingCode: String,
    @SerialName("device_name") val deviceName: String,
    @SerialName("public_key_pem") val publicKeyPem: String,
    @SerialName("app_version") val appVersion: String,
    @SerialName("parser_version") val parserVersion: String,
)

@Serializable
data class PairDeviceResponse(
    @SerialName("device_id") val deviceId: String,
    @SerialName("server_time") val serverTime: String,
)

@Serializable
data class HeartbeatRequest(
    @SerialName("pending_count") val pendingCount: Int,
    @SerialName("listener_enabled") val listenerEnabled: Boolean,
    @SerialName("sync_paused") val syncPaused: Boolean,
    @SerialName("app_version") val appVersion: String,
    @SerialName("parser_version") val parserVersion: String,
    @SerialName("last_error_code") val lastErrorCode: String?,
    @SerialName("last_capture_at") val lastCaptureAt: String?,
)
