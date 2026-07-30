package com.okari.consumereminder.notification

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.okari.consumereminder.AppGraph
import com.okari.consumereminder.model.NotificationSnapshot
import com.okari.consumereminder.parser.PaymentParser
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class PaymentNotificationListener : NotificationListenerService() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        // Package allow-listing happens before reading any extras.
        if (sbn.packageName !in PaymentParser.ALLOWED_PACKAGES) return
        val graph = AppGraph.from(applicationContext)
        if (!graph.preferences.consentAccepted || graph.preferences.paused) return
        val notification = sbn.notification
        val extras = notification.extras
        val snapshot = NotificationSnapshot(
            packageName = sbn.packageName,
            notificationKey = sbn.key,
            postedAt = sbn.postTime,
            title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty(),
            text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty(),
            bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty(),
            subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString().orEmpty(),
            textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
                ?.map(CharSequence::toString)
                .orEmpty(),
            channelId = notification.channelId.orEmpty(),
        )
        serviceScope.launch {
            graph.repository.capture(snapshot)
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        val graph = AppGraph.from(applicationContext)
        graph.scheduler.enqueueSync()
        graph.scheduler.ensurePeriodicHealth()
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }
}
