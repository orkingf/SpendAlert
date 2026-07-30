package com.okari.consumereminder.util

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.UUID

class UuidV7Test {
    @Test
    fun generatesVersionSevenRfcVariantUuid() {
        val value = UuidV7.generate(1_753_770_000_000)
        val uuid = UUID.fromString(value)
        assertEquals(7, uuid.version())
        assertEquals(2, uuid.variant())
        assertTrue(value.matches(Regex("^[0-9a-f-]{36}$")))
    }
}
