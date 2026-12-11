const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const PACKAGE = 'com.qiuzizhao.timer';

const SERVICE_KT = `package ${PACKAGE}

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.SoundPool
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import expo.modules.notifications.service.NotificationsService

/**
 * Foreground service that keeps the app process alive and plays the timer's
 * tick / finish sounds natively, so the countdown stays audible even when the
 * app is backgrounded (Android has no iOS-style audio background mode).
 */
class TimerForegroundService : Service() {
  companion object {
    const val CHANNEL_ID = "timer_foreground"
    const val NOTIFICATION_ID = 20260904
    const val ACTION_START = "com.qiuzizhao.timer.START"
    const val ACTION_UPDATE = "com.qiuzizhao.timer.UPDATE"
    const val ACTION_SUBTRACT_MINUTE = "com.qiuzizhao.timer.SUBTRACT_MINUTE"
    const val ACTION_ADD_MINUTE = "com.qiuzizhao.timer.ADD_MINUTE"
    const val ACTION_STOP = "com.qiuzizhao.timer.STOP"
    const val EXTRA_ENDS_AT = "endsAt"
    const val EXTRA_SOUND = "soundEnabled"
  }

  private val audioAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_ALARM)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
    .build()
  private lateinit var soundPool: SoundPool
  private var ringPlayer: MediaPlayer? = null
  private var tickSound = 0
  private var promptSound = 0
  private var subtractMinuteSound = 0
  private var addMinuteSound = 0

  private val handler = Handler(Looper.getMainLooper())
  @Volatile private var running = false
  private var endsAt = 0L
  private var soundEnabled = true
  private var tickSuppressedUntil = 0L

  private val tickRunnable = object : Runnable {
    override fun run() {
      if (!running) return
      val remaining = endsAt - System.currentTimeMillis()
      if (remaining <= 0) {
        finishTimer()
        return
      }
      if (soundEnabled && System.currentTimeMillis() >= tickSuppressedUntil) play(tickSound)
      handler.postDelayed(this, 1000L)
    }
  }

  private val finishRunnable = Runnable {
    if (running) {
      if (endsAt <= System.currentTimeMillis()) finishTimer()
      else scheduleFinish()
    }
  }

  override fun onCreate() {
    super.onCreate()
    createChannel()
    soundPool = SoundPool.Builder().setMaxStreams(4).setAudioAttributes(audioAttributes).build()
    tickSound = soundPool.load(this, R.raw.timer_tick, 1)
    promptSound = soundPool.load(this, R.raw.timer_prompt, 1)
    subtractMinuteSound = soundPool.load(this, R.raw.timer_subtract_minute_voice, 1)
    addMinuteSound = soundPool.load(this, R.raw.timer_add_minute_voice, 1)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> stopTimer()
      ACTION_START -> {
        releaseRing()
        endsAt = intent.getLongExtra(EXTRA_ENDS_AT, System.currentTimeMillis() + 1000)
        soundEnabled = intent.getBooleanExtra(EXTRA_SOUND, true)
        startForeground(NOTIFICATION_ID, buildNotification())
        running = true
        tickSuppressedUntil = 0L
        handler.removeCallbacks(tickRunnable)
        if (soundEnabled) play(promptSound)
        handler.postDelayed(tickRunnable, 1000L)
        scheduleFinish()
      }
      ACTION_UPDATE, ACTION_ADD_MINUTE, ACTION_SUBTRACT_MINUTE -> {
        endsAt = intent.getLongExtra(EXTRA_ENDS_AT, endsAt)
        soundEnabled = intent.getBooleanExtra(EXTRA_SOUND, soundEnabled)
        if (!running) {
          if (endsAt <= System.currentTimeMillis()) {
            if (ringPlayer == null || !soundEnabled) stopSelf()
            return START_NOT_STICKY
          }
          releaseRing()
          startForeground(NOTIFICATION_ID, buildNotification())
          running = true
          handler.postDelayed(tickRunnable, 1000L)
        }
        if (intent.action == ACTION_ADD_MINUTE && soundEnabled) play(addMinuteSound)
        if (intent.action == ACTION_SUBTRACT_MINUTE) {
          tickSuppressedUntil = System.currentTimeMillis() + 2200L
          if (soundEnabled) play(subtractMinuteSound)
        }
        scheduleFinish()
      }
      else -> {
        if (!running) startForeground(NOTIFICATION_ID, buildNotification())
      }
    }
    return START_NOT_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    running = false
    handler.removeCallbacks(tickRunnable)
    handler.removeCallbacks(finishRunnable)
    releaseRing()
    soundPool.release()
    stopForeground(true)
    super.onDestroy()
  }

  private fun stopTimer() {
    running = false
    handler.removeCallbacks(tickRunnable)
    handler.removeCallbacks(finishRunnable)
    stopForeground(true)
    stopSelf()
  }

  private fun scheduleFinish() {
    handler.removeCallbacks(finishRunnable)
    handler.postDelayed(finishRunnable, (endsAt - System.currentTimeMillis()).coerceAtLeast(0L))
  }

  private fun finishTimer() {
    running = false
    handler.removeCallbacks(tickRunnable)
    handler.removeCallbacks(finishRunnable)
    if (!soundEnabled) {
      stopSelf()
      return
    }

    try {
      val player = MediaPlayer.create(this, R.raw.timer_ring, audioAttributes, AudioManager.AUDIO_SESSION_ID_GENERATE)
      if (player == null) {
        stopSelf()
        return
      }
      ringPlayer = player
      player.setOnCompletionListener { if (ringPlayer === it) stopSelf() }
      player.setOnErrorListener { failedPlayer, _, _ ->
        if (ringPlayer === failedPlayer) stopSelf()
        true
      }
      player.start()
    } catch (failure: RuntimeException) {
      android.util.Log.w("TimerForegroundService", "Unable to play the finish alert", failure)
      stopSelf()
      return
    }
    try {
      NotificationsService.removeScheduledNotification(this, "timer-end-\${endsAt}")
    } catch (failure: RuntimeException) {
      android.util.Log.w("TimerForegroundService", "Unable to cancel the backup alert", failure)
    }
  }

  private fun releaseRing() {
    val player = ringPlayer
    ringPlayer = null
    player?.release()
  }

  private fun play(soundId: Int) {
    if (soundId <= 0) return
    soundPool.play(soundId, 1f, 1f, 1, 0, 1f)
  }

  private fun createChannel() {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val channel = NotificationChannel(
      CHANNEL_ID,
      "计时器后台运行",
      NotificationManager.IMPORTANCE_LOW
    )
    channel.setShowBadge(false)
    channel.description = "倒计时在后台运行时保持进程存活并播放提示音"
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(): Notification {
    val intent = Intent(this, MainActivity::class.java)
    val pending = PendingIntent.getActivity(
      this,
      0,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("计时进行中")
      .setContentText("倒计时正在后台运行")
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setOngoing(true)
      .setContentIntent(pending)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .build()
  }
}
`;

const MODULE_KT = `package ${PACKAGE}

import android.app.AlarmManager
import android.content.Intent
import android.os.Build
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class TimerForegroundModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "TimerForeground"

  @ReactMethod
  fun canScheduleExactAlarms(promise: Promise) {
    val alarmManager = reactApplicationContext.getSystemService(AlarmManager::class.java)
    promise.resolve(Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager?.canScheduleExactAlarms() == true)
  }

  @ReactMethod
  fun start(endsAt: Double, soundEnabled: Boolean) {
    val intent = serviceIntent(TimerForegroundService.ACTION_START)
      .putExtra(TimerForegroundService.EXTRA_ENDS_AT, endsAt.toLong())
      .putExtra(TimerForegroundService.EXTRA_SOUND, soundEnabled)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      reactApplicationContext.startForegroundService(intent)
    } else {
      reactApplicationContext.startService(intent)
    }
  }

  @ReactMethod
  fun update(endsAt: Double, soundEnabled: Boolean) {
    reactApplicationContext.startService(
      serviceIntent(TimerForegroundService.ACTION_UPDATE)
        .putExtra(TimerForegroundService.EXTRA_ENDS_AT, endsAt.toLong())
        .putExtra(TimerForegroundService.EXTRA_SOUND, soundEnabled)
    )
  }

  @ReactMethod
  fun addMinute(endsAt: Double, soundEnabled: Boolean) {
    reactApplicationContext.startService(
      serviceIntent(TimerForegroundService.ACTION_ADD_MINUTE)
        .putExtra(TimerForegroundService.EXTRA_ENDS_AT, endsAt.toLong())
        .putExtra(TimerForegroundService.EXTRA_SOUND, soundEnabled)
    )
  }

  @ReactMethod
  fun subtractMinute(endsAt: Double, soundEnabled: Boolean) {
    reactApplicationContext.startService(
      serviceIntent(TimerForegroundService.ACTION_SUBTRACT_MINUTE)
        .putExtra(TimerForegroundService.EXTRA_ENDS_AT, endsAt.toLong())
        .putExtra(TimerForegroundService.EXTRA_SOUND, soundEnabled)
    )
  }

  @ReactMethod
  fun stop() {
    reactApplicationContext.stopService(
      serviceIntent(TimerForegroundService.ACTION_STOP)
    )
  }

  private fun serviceIntent(action: String): Intent =
    Intent(reactApplicationContext, TimerForegroundService::class.java).setAction(action)
}
`;

const PACKAGE_KT = `package ${PACKAGE}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class TimerForegroundPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(TimerForegroundModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

function withServiceManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const permissions = manifest['uses-permission'] || [];
    const addPermission = (name, maxSdkVersion) => {
      if (!permissions.some((p) => p.$['android:name'] === name)) {
        const attributes = { 'android:name': name };
        if (maxSdkVersion) attributes['android:maxSdkVersion'] = String(maxSdkVersion);
        permissions.push({ $: attributes });
      }
    };
    addPermission('android.permission.FOREGROUND_SERVICE');
    addPermission('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK');
    addPermission('android.permission.POST_NOTIFICATIONS');
    // This app's primary function is a precise timer. API 31–32 use the older permission.
    addPermission('android.permission.SCHEDULE_EXACT_ALARM', 32);
    addPermission('android.permission.USE_EXACT_ALARM');
    manifest['uses-permission'] = permissions;

    const application = manifest.application && manifest.application[0];
    if (application) {
      const services = application.service || [];
      const exists = services.some((s) => s.$['android:name'] === '.TimerForegroundService');
      if (!exists) {
        services.push({
          $: {
            'android:name': '.TimerForegroundService',
            'android:enabled': 'true',
            'android:exported': 'false',
            'android:foregroundServiceType': 'mediaPlayback',
          },
        });
      }
      application.service = services;
    }

    return cfg;
  });
}

function withServiceSources(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const root = cfg.modRequest.platformProjectRoot;
      const base = path.join(root, 'app', 'src', 'main', 'java', ...PACKAGE.split('.'));
      fs.mkdirSync(base, { recursive: true });
      fs.writeFileSync(path.join(base, 'TimerForegroundService.kt'), SERVICE_KT);
      fs.writeFileSync(path.join(base, 'TimerForegroundModule.kt'), MODULE_KT);
      fs.writeFileSync(path.join(base, 'TimerForegroundPackage.kt'), PACKAGE_KT);
      // Copy timer sounds into raw resources so the service can play them.
      const projectRoot = cfg.modRequest.projectRoot;
      const sounds = path.join(projectRoot, 'assets', 'sounds');
      const raw = path.join(root, 'app', 'src', 'main', 'res', 'raw');
      fs.mkdirSync(raw, { recursive: true });
      // Remove the legacy recording when regenerating an existing native project.
      fs.rmSync(path.join(raw, 'timer_add_minute_voice.mp3'), { force: true });
      const mapping = [
        ['timer-tick.wav', 'timer_tick.wav'],
        ['timer-ring.wav', 'timer_ring.wav'],
        ['timer-prompt.wav', 'timer_prompt.wav'],
        ['timer-subtract-minute-voice.wav', 'timer_subtract_minute_voice.wav'],
        ['timer-add-minute-voice.wav', 'timer_add_minute_voice.wav'],
      ];
      for (const [from, to] of mapping) {
        const src = path.join(sounds, from);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(raw, to));
      }
      return cfg;
    },
  ]);
}

function withServicePackage(config) {
  return withMainApplication(config, (cfg) => {
    const source =
      typeof cfg.modResults === 'string' ? cfg.modResults : cfg.modResults.contents;
    const patched = source.replace(
      /\/\/ Packages that cannot be autolinked yet can be added manually here, for example:\s*\n\s*\/\/ add\(MyReactNativePackage\(\)\)/,
      '// Packages that cannot be autolinked yet can be added manually here, for example:\n              add(TimerForegroundPackage())'
    );
    if (typeof cfg.modResults === 'string') {
      cfg.modResults = patched;
    } else {
      cfg.modResults.contents = patched;
    }
    return cfg;
  });
}

module.exports = function withTimerForegroundService(config) {
  config = withServiceManifest(config);
  config = withServiceSources(config);
  config = withServicePackage(config);
  return config;
};
