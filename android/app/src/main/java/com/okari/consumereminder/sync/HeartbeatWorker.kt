package com.okari.consumereminder.sync

import android.content.Context
import androidx.core.app.NotificationManagerCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.okari.consumereminder.AppGraph
import com.okari.consumereminder.BuildConfig
import com.okari.consumereminder.model.HeartbeatRequest
import com.okari.consumereminder.network.ApiException
import com.okari.consumereminder.parser.PaymentParser
import kotlinx.coroutines.CancellationException

class HeartbeatWorker(
    appContext: Context,
    workerParameters: WorkerParameters,
) : CoroutineWorker(appContext, workerParameters) {
    override suspend fun doWork(): Result {
        val graph = AppGraph.from(applicationContext)
        if (!graph.preferences.paired) return Result.success()
        return try {
            sendHeartbeat(graph, applicationContext)
            graph.repository.cleanupUploadedRaw()
            if (!graph.preferences.paused && graph.repository.pendingCountNow() > 0) {
                graph.scheduler.enqueueSync()
            }
            Result.success()
        } catch (error: ApiException) {
            if (error.statusCode == 401 || error.statusCode == 403) {
                Result.failure()
            } else {
                Result.retry()
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        suspend fun sendHeartbeat(graph: AppGraph, context: Context) {
            graph.api.heartbeat(
                HeartbeatRequest(
                    pendingCount = graph.repository.pendingCountNow(),
                    listenerEnabled = NotificationManagerCompat
                        .getEnabledListenerPackages(context)
                        .contains(context.packageName),
                    syncPaused = graph.preferences.paused,
                    appVersion = BuildConfig.VERSION_NAME,
                    parserVersion = PaymentParser.VERSION,
                    lastErrorCode = graph.preferences.lastErrorCode,
                    lastCaptureAt = graph.preferences.lastCaptureAt,
                ),
            )
        }
    }
}
