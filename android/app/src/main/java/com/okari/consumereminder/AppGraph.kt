package com.okari.consumereminder

import android.content.Context
import com.okari.consumereminder.crypto.CryptoManager
import com.okari.consumereminder.crypto.DeviceSigner
import com.okari.consumereminder.data.AppDatabase
import com.okari.consumereminder.data.AppPreferences
import com.okari.consumereminder.data.QueueRepository
import com.okari.consumereminder.network.ApiClient
import com.okari.consumereminder.parser.PaymentParser
import com.okari.consumereminder.sync.SyncScheduler

class AppGraph private constructor(context: Context) {
    private val appContext = context.applicationContext
    val preferences = AppPreferences(appContext)
    val signer = DeviceSigner()
    val crypto = CryptoManager()
    val scheduler = SyncScheduler(appContext)
    val api = ApiClient(preferences, signer)
    val repository = QueueRepository(
        dao = AppDatabase.get(appContext).queueDao(),
        preferences = preferences,
        parser = PaymentParser(),
        crypto = crypto,
        signer = signer,
        scheduler = scheduler,
    )

    companion object {
        @Volatile
        private var instance: AppGraph? = null

        fun from(context: Context): AppGraph = instance ?: synchronized(this) {
            instance ?: AppGraph(context).also { instance = it }
        }
    }
}
