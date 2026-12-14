package today.eventis.nativecallring

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NativeCallRingModule : Module() {
  private val lock = Any()
  private val mainHandler = Handler(Looper.getMainLooper())
  private var activeRingtone: Ringtone? = null
  private var isRinging = false

  private val loopRunnable = object : Runnable {
    override fun run() {
      synchronized(lock) {
        val ringtone = activeRingtone
        if (!isRinging || ringtone == null) return
        runCatching {
          if (!ringtone.isPlaying) {
            ringtone.play()
          }
        }
        mainHandler.postDelayed(this, 1200L)
      }
    }
  }

  private val reactContext: Context?
    get() = appContext.reactContext

  private fun getVibrator(context: Context): Vibrator? {
    return runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
        manager?.defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
      }
    }.getOrNull()
  }

  private fun startVibration(context: Context) {
    val vibrator = getVibrator(context) ?: return
    val pattern = longArrayOf(0L, 650L, 850L)
    runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val attrs = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        @Suppress("DEPRECATION")
        vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0), attrs)
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(pattern, 0)
      }
    }
  }

  private fun stopVibration(context: Context?) {
    if (context == null) return
    runCatching {
      getVibrator(context)?.cancel()
    }
  }

  private fun stopRingtoneInternal() {
    synchronized(lock) {
      isRinging = false
      mainHandler.removeCallbacks(loopRunnable)
      runCatching { activeRingtone?.stop() }
      activeRingtone = null
      stopVibration(reactContext)
    }
  }

  private fun startRingtoneInternal(): Boolean {
    val context = reactContext ?: return false
    synchronized(lock) {
      stopRingtoneInternal()

      val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      val ringerMode = audioManager?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL

      // Respect phone Silent mode completely (no sound, no vibration).
      if (ringerMode == AudioManager.RINGER_MODE_SILENT) {
        return true
      }

      // Respect phone Vibrate mode (vibrate only, no sound).
      if (ringerMode == AudioManager.RINGER_MODE_VIBRATE) {
        isRinging = true
        startVibration(context)
        return true
      }

      val ringtoneUri =
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
          ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
          ?: return false

      val ringtone = RingtoneManager.getRingtone(context, ringtoneUri) ?: return false
      runCatching {
        ringtone.audioAttributes = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        runCatching { ringtone.isLooping = true }
      }

      val started = runCatching {
        ringtone.play()
        true
      }.getOrDefault(false)

      if (!started) {
        return false
      }

      activeRingtone = ringtone
      isRinging = true

      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
        mainHandler.postDelayed(loopRunnable, 1200L)
      }

      // Vibrate while ringing only if the user has "Vibrate for calls" enabled on Android.
      val vibrateWhenRinging = runCatching {
        Settings.System.getInt(context.contentResolver, "vibrate_when_ringing", 1) != 0
      }.getOrDefault(true)
      if (vibrateWhenRinging) {
        startVibration(context)
      }

      return true
    }
  }

  override fun definition() = ModuleDefinition {
    Name("NativeCallRing")

    Events("onAnswer", "onDecline")

    AsyncFunction("startSystemRingtone") {
      startRingtoneInternal()
    }

    AsyncFunction("stopSystemRingtone") {
      stopRingtoneInternal()
    }

    AsyncFunction("startOngoingCallService") { peerName: String, isVideo: Boolean ->
      val context = reactContext ?: return@AsyncFunction false
      OngoingCallForegroundService.start(context, peerName, isVideo)
    }

    AsyncFunction("stopOngoingCallService") {
      reactContext?.let { OngoingCallForegroundService.stop(it) }
    }

    // iOS CallKit methods exposed as safe no-ops on Android.
    AsyncFunction("reportIncomingCall") { _: String, _: String, _: Boolean ->
      false
    }

    AsyncFunction("reportCallConnected") { _: String? ->
      Unit
    }

    AsyncFunction("endCall") { _: String? ->
      stopRingtoneInternal()
      reactContext?.let { OngoingCallForegroundService.stop(it) }
    }

    OnDestroy {
      stopRingtoneInternal()
      reactContext?.let { OngoingCallForegroundService.stop(it) }
    }
  }
}
