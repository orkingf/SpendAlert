package com.okari.consumereminder.data

import androidx.room.Entity
import androidx.room.PrimaryKey
import com.okari.consumereminder.model.Confidence
import com.okari.consumereminder.model.EventType
import com.okari.consumereminder.model.Platform

enum class QueueState {
    PENDING,
    UPLOADED,
    ERROR,
}

@Entity(tableName = "payment_queue")
data class QueueEntity(
    @PrimaryKey val eventId: String,
    val sourceKeyDigest: String,
    val capturedAt: Long,
    val state: String,
    val encryptedPayload: ByteArray,
    val payloadIv: ByteArray,
    val attemptCount: Int = 0,
    val lastErrorCode: String? = null,
    val uploadedAt: Long? = null,
)

data class LocalQueueItem(
    val eventId: String,
    val occurredAt: String,
    val platform: Platform,
    val eventType: EventType,
    val amountFen: Long,
    val confidence: Confidence,
    val state: String,
)
