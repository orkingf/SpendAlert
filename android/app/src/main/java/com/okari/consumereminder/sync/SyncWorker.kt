package com.okari.consumereminder.sync

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.okari.consumereminder.AppGraph
import com.okari.consumereminder.model.BatchUploadRequest
import com.okari.consumereminder.network.ApiException
import kotlinx.coroutines.CancellationException

class SyncWorker(
    appContext: Context,
    workerParameters: WorkerParameters,
) : CoroutineWorker(appContext, workerParameters) {
    override suspend fun doWork(): Result {
        val graph = AppGraph.from(applicationContext)
        return graph.repository.withQueueLock sync@{
            if (!graph.preferences.paired || graph.preferences.paused) {
                return@sync Result.success()
            }
            repeat(MAX_BATCHES_PER_RUN) {
                if (graph.preferences.paused) return@sync Result.success()
                val pending = runCatching { graph.repository.pending() }.getOrElse {
                    graph.preferences.lastErrorCode = "local_decrypt_failed"
                    return@sync Result.failure()
                }
                if (pending.isEmpty()) {
                    HeartbeatWorker.sendHeartbeat(graph, applicationContext)
                    graph.repository.cleanupUploadedRaw()
                    return@sync Result.success()
                }
                val ids = pending.map { it.first.eventId }
                try {
                    if (graph.preferences.paused) return@sync Result.success()
                    val response = graph.api.upload(
                        BatchUploadRequest(pending.map { it.second.upload }),
                    )
                    val completed = (response.accepted + response.duplicates).toSet()
                    if (!completed.containsAll(ids)) {
                        graph.repository.markFailed(
                            ids.filterNot(completed::contains),
                            "partial_response",
                        )
                        return@sync Result.retry()
                    }
                    graph.repository.markUploaded(ids)
                    graph.preferences.lastErrorCode = null
                } catch (error: ApiException) {
                    graph.repository.markFailed(ids, error.errorCode)
                    return@sync if (error.statusCode == 401 || error.statusCode == 403) {
                        Result.failure()
                    } else {
                        Result.retry()
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    graph.repository.markFailed(ids, "network_error")
                    return@sync Result.retry()
                }
            }
            // Keep a single queue consumer but yield between large bursts.
            Result.retry()
        }
    }

    companion object {
        private const val MAX_BATCHES_PER_RUN = 10
    }
}
