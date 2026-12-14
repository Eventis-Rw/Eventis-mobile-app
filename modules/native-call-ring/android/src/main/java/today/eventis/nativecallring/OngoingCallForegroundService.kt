package today.eventis.nativecallring

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Keeps the Android microphone audio stream active when the user backgrounds Eventis
 * or locks the screen during an active voice/video call, and cleanly releases the
 * foreground session the instant the call ends.
 */
class OngoingCallForegroundService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopForegroundCompat()
      stopSelf()
      return START_NOT_STICKY
    }

    // Android 14+ requires RECORD_AUDIO to be granted before starting a microphone FGS.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      val hasMic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
      if (!hasMic) {
        stopSelf()
        return START_NOT_STICKY
      }
    }

    val peerName = intent?.getStringExtra(EXTRA_PEER_NAME)?.takeIf { it.isNotBlank() } ?: "Eventis"
    val isVideo = intent?.getBooleanExtra(EXTRA_IS_VIDEO, false) ?: false

    ensureChannel()
    val notification = buildNotification(peerName, isVideo)

    val started = runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      true
    }.getOrDefault(false)

    if (!started) {
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    stopForegroundCompat()
    stopSelf()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    stopForegroundCompat()
    super.onDestroy()
  }

  private fun stopForegroundCompat() {
    runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
    }
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      "Ongoing calls",
      NotificationManager.IMPORTANCE_LOW,
    ).apply {
      description = "Keeps your microphone active while you are on a call outside Eventis."
      setSound(null, null)
      enableVibration(false)
      setShowBadge(false)
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(peerName: String, isVideo: Boolean): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    } else {
      PendingIntent.FLAG_UPDATE_CURRENT
    }
    val contentIntent = launchIntent?.let {
      PendingIntent.getActivity(this, 0, it, pendingFlags)
    }

    val title = if (isVideo) "Ongoing video call" else "Ongoing voice call"
    val body = "With $peerName · Tap to return to Eventis"
    val smallIcon = applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.sym_call_outgoing

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }

    return builder
      .setContentTitle(title)
      .setContentText(body)
      .setSmallIcon(smallIcon)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_CALL)
      .setUsesChronometer(true)
      .apply {
        if (contentIntent != null) setContentIntent(contentIntent)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
      }
      .build()
  }

  companion object {
    const val CHANNEL_ID = "eventis_ongoing_call"
    const val NOTIFICATION_ID = 44019
    const val ACTION_START = "today.eventis.nativecallring.ACTION_START_ONGOING_CALL"
    const val ACTION_STOP = "today.eventis.nativecallring.ACTION_STOP_ONGOING_CALL"
    const val EXTRA_PEER_NAME = "peer_name"
    const val EXTRA_IS_VIDEO = "is_video"

    fun start(context: Context, peerName: String, isVideo: Boolean): Boolean {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        val hasMic = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (!hasMic) return false
      }
      return runCatching {
        val intent = Intent(context, OngoingCallForegroundService::class.java).apply {
          action = ACTION_START
          putExtra(EXTRA_PEER_NAME, peerName)
          putExtra(EXTRA_IS_VIDEO, isVideo)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        true
      }.getOrDefault(false)
    }

    fun stop(context: Context) {
      runCatching {
        context.stopService(Intent(context, OngoingCallForegroundService::class.java))
      }
    }
  }
}
