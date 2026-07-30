package com.okari.consumereminder.sync

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

class SyncScheduler(context: Context) {
    private val workManager = WorkManager.getInstance(context.applicationContext)
    private val connected = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

    fun enqueueSync() {
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(connected)
            .setBackoffCriteria(
                androidx.work.BackoffPolicy.EXPONENTIAL,
                30,
                TimeUnit.SECONDS,
            )
            .build()
        workManager.enqueueUniqueWork(
            SYNC_WORK,
            ExistingWorkPolicy.KEEP,
            request,
        )
    }

    fun ensurePeriodicHealth() {
        val request = PeriodicWorkRequestBuilder<HeartbeatWorker>(15, TimeUnit.MINUTES)
            .setConstraints(connected)
            .build()
        workManager.enqueueUniquePeriodicWork(
            HEARTBEAT_WORK,
            ExistingPeriodicWorkPolicy.UPDATE,
            request,
        )
    }

    fun enqueueHeartbeat() {
        val request = OneTimeWorkRequestBuilder<HeartbeatWorker>()
            .setConstraints(connected)
            .build()
        workManager.enqueueUniqueWork(
            HEARTBEAT_NOW_WORK,
            ExistingWorkPolicy.REPLACE,
            request,
        )
    }

    fun pauseSync() {
        workManager.cancelUniqueWork(SYNC_WORK)
    }

    companion object {
        private const val SYNC_WORK = "consume-reminder-event-sync"
        private const val HEARTBEAT_WORK = "consume-reminder-health"
        private const val HEARTBEAT_NOW_WORK = "consume-reminder-health-now"
    }
}
