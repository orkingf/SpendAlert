package com.okari.consumereminder.ui

import android.app.Application
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.okari.consumereminder.AppGraph
import com.okari.consumereminder.BuildConfig
import com.okari.consumereminder.data.LocalQueueItem
import com.okari.consumereminder.parser.PaymentParser
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch

data class AppUiState(
    val consentAccepted: Boolean = false,
    val paired: Boolean = false,
    val paused: Boolean = false,
    val listenerEnabled: Boolean = false,
    val apiBaseUrl: String = "",
    val deviceName: String = "A 的 OPPO 手机",
    val deviceId: String? = null,
    val pendingCount: Int = 0,
    val recent: List<LocalQueueItem> = emptyList(),
    val pairing: Boolean = false,
    val message: String? = null,
    val error: String? = null,
)

class AppViewModel(application: Application) : AndroidViewModel(application) {
    private val graph = AppGraph.from(application)
    private val _state = MutableStateFlow(AppUiState())
    val state: StateFlow<AppUiState> = _state.asStateFlow()

    init {
        refresh()
        viewModelScope.launch {
            combine(graph.repository.recent, graph.repository.pendingCount) { recent, count ->
                recent to count
            }.collect { (recent, count) ->
                _state.value = snapshot().copy(recent = recent, pendingCount = count)
            }
        }
    }

    fun refresh() {
        _state.value = snapshot().copy(
            recent = _state.value.recent,
            pendingCount = _state.value.pendingCount,
        )
    }

    fun acceptConsent() {
        graph.preferences.consentAccepted = true
        refresh()
    }

    fun setPaused(paused: Boolean) {
        graph.preferences.paused = paused
        if (paused) graph.scheduler.pauseSync() else graph.scheduler.enqueueSync()
        graph.scheduler.enqueueHeartbeat()
        refresh()
    }

    fun pair(apiBaseUrl: String, pairingCode: String, deviceName: String) {
        if (!apiBaseUrl.startsWith("https://")) {
            _state.value = _state.value.copy(error = "服务器地址必须使用 HTTPS。")
            return
        }
        if (!pairingCode.matches(Regex("""\d{8}"""))) {
            _state.value = _state.value.copy(error = "请输入 8 位数字配对码。")
            return
        }
        if (deviceName.isBlank()) {
            _state.value = _state.value.copy(error = "请输入设备名称。")
            return
        }
        _state.value = _state.value.copy(pairing = true, error = null, message = null)
        viewModelScope.launch {
            runCatching {
                graph.api.pair(
                    apiBaseUrl = apiBaseUrl.trimEnd('/'),
                    pairingCode = pairingCode,
                    deviceName = deviceName.trim(),
                    appVersion = BuildConfig.VERSION_NAME,
                    parserVersion = PaymentParser.VERSION,
                )
            }.onSuccess { result ->
                graph.preferences.apiBaseUrl = apiBaseUrl
                graph.preferences.deviceName = deviceName.trim()
                graph.preferences.deviceId = result.deviceId
                graph.scheduler.enqueueSync()
                graph.scheduler.ensurePeriodicHealth()
                _state.value = snapshot().copy(message = "设备配对成功。")
            }.onFailure { error ->
                _state.value = snapshot().copy(
                    pairing = false,
                    error = error.message ?: "配对失败，请检查服务器地址和配对码。",
                )
            }
        }
    }

    fun deleteLocal(eventId: String) {
        viewModelScope.launch {
            graph.repository.delete(eventId)
        }
    }

    suspend fun diagnosticText(eventId: String): String? =
        graph.repository.diagnosticText(eventId)

    fun clearMessage() {
        _state.value = _state.value.copy(message = null, error = null)
    }

    private fun snapshot(): AppUiState {
        val preferences = graph.preferences
        return AppUiState(
            consentAccepted = preferences.consentAccepted,
            paired = preferences.paired,
            paused = preferences.paused,
            listenerEnabled = NotificationManagerCompat
                .getEnabledListenerPackages(getApplication())
                .contains(getApplication<Application>().packageName),
            apiBaseUrl = preferences.apiBaseUrl,
            deviceName = preferences.deviceName,
            deviceId = preferences.deviceId,
            pairing = false,
            recent = _state.value.recent,
            pendingCount = _state.value.pendingCount,
        )
    }
}
