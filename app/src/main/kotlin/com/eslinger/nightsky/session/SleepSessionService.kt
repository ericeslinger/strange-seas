package com.eslinger.nightsky.session

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.eslinger.nightsky.MainActivity
import com.eslinger.nightsky.NightSkyApplication
import com.eslinger.nightsky.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * Keeps the night alive while the phone is on the nightstand with the screen off.
 *
 * The service owns no logic of its own — [SessionController] does the work at application scope.
 * This exists to hold the foreground-service promise (and a wake lock, since cues are minutes apart
 * and doze would otherwise let the schedule drift) and to give the user a stop button.
 */
class SleepSessionService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var wakeLock: PowerManager.WakeLock? = null

    private val controller: SessionController
        get() = (application as NightSkyApplication).container.sessionController

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                controller.stop()
                stopSelf()
                return START_NOT_STICKY
            }
        }

        startForeground(NOTIFICATION_ID, buildNotification(getString(R.string.session_notification_title)))
        acquireWakeLock()
        controller.start()

        scope.launch {
            controller.state.collectLatest { state ->
                when (state) {
                    is SessionState.Idle -> stopSelf()
                    is SessionState.Failed -> {
                        updateNotification(state.message)
                    }
                    is SessionState.Preparing -> updateNotification(getString(R.string.session_notification_title))
                    is SessionState.Running -> updateNotification(describe(state))
                }
            }
        }

        // Restarting without the plan would silently narrate the wrong sky; the user can restart.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        releaseWakeLock()
        scope.cancel()
        super.onDestroy()
    }

    private fun describe(state: SessionState.Running): String {
        state.nowNarrating?.let { return "Now: ${it.displayName}" }
        val next = state.remainingEvents.firstOrNull() ?: return "Winding down"
        return "Next: ${next.displayName}, ${next.positionPhrase}"
    }

    private fun buildNotification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val stop = PendingIntent.getService(
            this,
            1,
            Intent(this, SleepSessionService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.session_notification_title))
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentIntent(open)
            .addAction(0, getString(R.string.session_notification_stop), stop)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification(text))
    }

    private fun createChannel() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.session_channel_name),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = getString(R.string.session_channel_description)
            setSound(null, null)
            enableVibration(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun acquireWakeLock() {
        if (wakeLock != null) return
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG).apply {
            setReferenceCounted(false)
            acquire(MAX_SESSION_MILLIS)
        }
    }

    private fun releaseWakeLock() {
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
    }

    companion object {
        private const val CHANNEL_ID = "sleep_session"
        private const val NOTIFICATION_ID = 1
        private const val WAKE_LOCK_TAG = "nightsky:session"

        /** Hard ceiling so a crashed session can never hold the CPU awake all night. */
        private const val MAX_SESSION_MILLIS = 10 * 60 * 60 * 1000L

        const val ACTION_STOP = "com.eslinger.nightsky.action.STOP_SESSION"

        fun start(context: Context) {
            context.startForegroundService(Intent(context, SleepSessionService::class.java))
        }

        fun stop(context: Context) {
            context.startService(Intent(context, SleepSessionService::class.java).setAction(ACTION_STOP))
        }
    }
}
