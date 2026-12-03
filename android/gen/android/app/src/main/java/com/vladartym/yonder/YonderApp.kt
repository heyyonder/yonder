package com.vladartym.yonder

import android.app.Application
import android.provider.Settings
import io.sentry.android.core.SentryAndroid

// Sentry starts here, not by itself (io.sentry.auto-init is false in AndroidManifest.xml), so that it can stay off on
// Firebase Test Lab. The pre-launch test of Google Play runs the app there on x86_64 emulators, and their own graphics
// crash after the app closes, with no frame of the app (Sentry YONDER-1H, YONDER-1M).
class YonderApp : Application() {
  override fun onCreate() {
    super.onCreate()
    if (Settings.System.getString(contentResolver, "firebase.test.lab") != "true") SentryAndroid.init(this)
  }
}
