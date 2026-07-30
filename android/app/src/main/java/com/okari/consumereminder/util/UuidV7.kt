package com.okari.consumereminder.util

import java.security.SecureRandom
import java.util.UUID

object UuidV7 {
    private val random = SecureRandom()

    fun generate(timestampMillis: Long = System.currentTimeMillis()): String {
        val bytes = ByteArray(16)
        random.nextBytes(bytes)
        bytes[0] = (timestampMillis ushr 40).toByte()
        bytes[1] = (timestampMillis ushr 32).toByte()
        bytes[2] = (timestampMillis ushr 24).toByte()
        bytes[3] = (timestampMillis ushr 16).toByte()
        bytes[4] = (timestampMillis ushr 8).toByte()
        bytes[5] = timestampMillis.toByte()
        bytes[6] = ((bytes[6].toInt() and 0x0F) or 0x70).toByte()
        bytes[8] = ((bytes[8].toInt() and 0x3F) or 0x80).toByte()
        val buffer = java.nio.ByteBuffer.wrap(bytes)
        return UUID(buffer.long, buffer.long).toString()
    }
}
