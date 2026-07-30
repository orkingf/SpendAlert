package com.okari.consumereminder.network

import android.util.Base64
import com.okari.consumereminder.crypto.DeviceSigner
import com.okari.consumereminder.data.AppPreferences
import com.okari.consumereminder.model.BatchUploadRequest
import com.okari.consumereminder.model.BatchUploadResponse
import com.okari.consumereminder.model.HeartbeatRequest
import com.okari.consumereminder.model.PairDeviceRequest
import com.okari.consumereminder.model.PairDeviceResponse
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class ApiException(
    val statusCode: Int,
    val errorCode: String,
    message: String,
) : Exception(message)

class ApiClient(
    private val preferences: AppPreferences,
    private val signer: DeviceSigner,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .callTimeout(30, TimeUnit.SECONDS)
        .build(),
) {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = true
    }
    private val mediaType = "application/json; charset=utf-8".toMediaType()
    private val random = SecureRandom()

    suspend fun pair(
        apiBaseUrl: String,
        pairingCode: String,
        deviceName: String,
        appVersion: String,
        parserVersion: String,
    ): PairDeviceResponse {
        require(apiBaseUrl.startsWith("https://")) { "服务器地址必须使用 HTTPS。" }
        val requestBody = PairDeviceRequest(
            pairingCode = pairingCode,
            deviceName = deviceName,
            publicKeyPem = signer.publicKeyPem(),
            appVersion = appVersion,
            parserVersion = parserVersion,
        )
        val body = json.encodeToString(requestBody)
        val request = Request.Builder()
            .url("${apiBaseUrl.trimEnd('/')}/api/v1/devices/pair")
            .post(body.toRequestBody(mediaType))
            .build()
        val before = System.currentTimeMillis()
        val response = execute(request)
        val after = System.currentTimeMillis()
        val parsed = json.decodeFromString<PairDeviceResponse>(response)
        val serverTime = Instant.parse(parsed.serverTime).toEpochMilli()
        preferences.serverClockOffsetMillis = serverTime - ((before + after) / 2)
        return parsed
    }

    suspend fun upload(batch: BatchUploadRequest): BatchUploadResponse {
        val body = json.encodeToString(batch)
        val response = signedPost("/api/v1/payment-events:batch", body)
        return json.decodeFromString(response)
    }

    suspend fun heartbeat(heartbeat: HeartbeatRequest) {
        signedPost("/api/v1/device-heartbeats", json.encodeToString(heartbeat))
    }

    private suspend fun signedPost(path: String, body: String): String {
        val baseUrl = preferences.apiBaseUrl
        val deviceId = preferences.deviceId
            ?: throw ApiException(401, "device_not_paired", "设备尚未配对。")
        require(baseUrl.startsWith("https://")) { "服务器地址必须使用 HTTPS。" }
        val timestamp = (
            (System.currentTimeMillis() + preferences.serverClockOffsetMillis) / 1000
            ).toString()
        val nonceBytes = ByteArray(18).also(random::nextBytes)
        val nonce = Base64.encodeToString(
            nonceBytes,
            Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP,
        )
        val bodyHash = MessageDigest.getInstance("SHA-256")
            .digest(body.toByteArray(Charsets.UTF_8))
            .joinToString("") { byte -> "%02x".format(byte) }
        val canonical = listOf("POST", path, timestamp, nonce, bodyHash).joinToString("\n")
        val request = Request.Builder()
            .url("$baseUrl$path")
            .header("X-Device-Id", deviceId)
            .header("X-Timestamp", timestamp)
            .header("X-Nonce", nonce)
            .header("X-Body-SHA256", bodyHash)
            .header("X-Signature", signer.sign(canonical))
            .post(body.toRequestBody(mediaType))
            .build()
        return execute(request)
    }

    private suspend fun execute(request: Request): String =
        suspendCancellableCoroutine { continuation ->
            val call = client.newCall(request)
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(
                object : Callback {
                    override fun onFailure(call: Call, error: IOException) {
                        if (continuation.isActive) {
                            continuation.resumeWithException(error)
                        }
                    }

                    override fun onResponse(call: Call, response: Response) {
                        response.use {
                            val responseBody = response.body.string()
                            if (!continuation.isActive) return
                            if (!response.isSuccessful) {
                                val code = runCatching {
                                    json.parseToJsonElement(responseBody)
                                        .jsonObject["error"]
                                        ?.jsonObject
                                        ?.get("code")
                                        ?.toString()
                                        ?.trim('"')
                                }.getOrNull() ?: "http_${response.code}"
                                continuation.resumeWithException(
                                    ApiException(
                                        response.code,
                                        code,
                                        "服务器拒绝了请求（${response.code}）。",
                                    ),
                                )
                                return
                            }
                            continuation.resume(responseBody)
                        }
                    }
                },
            )
        }
}
