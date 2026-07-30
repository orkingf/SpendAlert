package com.okari.consumereminder

import android.app.Application

class ConsumeReminderApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        AppGraph.from(this).scheduler.ensurePeriodicHealth()
    }
}
