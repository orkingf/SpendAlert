package com.okari.consumereminder.data

import android.content.Context
import com.okari.consumereminder.BuildConfig

class AppPreferences(context: Context) {
    private val preferences = context.getSharedPreferences(
        "consume-reminder-settings",
        Context.MODE_PRIVATE,
    )

    var apiBaseUrl: String
        get() = preferences.getString(KEY_API_BASE_URL, BuildConfig.DEFAULT_API_BASE_URL).orEmpty()
        set(value) {
            preferences.edit().putString(KEY_API_BASE_URL, value.trimEnd('/')).apply()
        }

    var deviceId: String?
        get() = preferences.getString(KEY_DEVICE_ID, null)
        set(value) {
            preferences.edit().putString(KEY_DEVICE_ID, value).apply()
        }

    var deviceName: String
        get() = preferences.getString(KEY_DEVICE_NAME, "A 的 OPPO 手机").orEmpty()
        set(value) {
            preferences.edit().putString(KEY_DEVICE_NAME, value).apply()
        }

    var paused: Boolean
        get() = preferences.getBoolean(KEY_PAUSED, false)
        set(value) {
            preferences.edit().putBoolean(KEY_PAUSED, value).apply()
        }

    var consentAccepted: Boolean
        get() = preferences.getBoolean(KEY_CONSENT, false)
        set(value) {
            preferences.edit().putBoolean(KEY_CONSENT, value).apply()
        }

    var serverClockOffsetMillis: Long
        get() = preferences.getLong(KEY_CLOCK_OFFSET, 0)
        set(value) {
            preferences.edit().putLong(KEY_CLOCK_OFFSET, value).apply()
        }

    var lastErrorCode: String?
        get() = preferences.getString(KEY_LAST_ERROR, null)
        set(value) {
            preferences.edit().putString(KEY_LAST_ERROR, value).apply()
        }

    var lastCaptureAt: String?
        get() = preferences.getString(KEY_LAST_CAPTURE, null)
        set(value) {
            preferences.edit().putString(KEY_LAST_CAPTURE, value).apply()
        }

    val paired: Boolean
        get() = !deviceId.isNullOrBlank() && apiBaseUrl.startsWith("https://")

    companion object {
        private const val KEY_API_BASE_URL = "api_base_url"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_DEVICE_NAME = "device_name"
        private const val KEY_PAUSED = "paused"
        private const val KEY_CONSENT = "consent"
        private const val KEY_CLOCK_OFFSET = "server_clock_offset"
        private const val KEY_LAST_ERROR = "last_error"
        private const val KEY_LAST_CAPTURE = "last_capture"
    }
}
