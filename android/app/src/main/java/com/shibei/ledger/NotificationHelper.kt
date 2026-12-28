package com.shibei.ledger

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

enum class ResultTone {
    SUCCESS,
    DUPLICATE,
    ERROR,
    INFO,
}

/**
 * 识图入账通知管理：
 * - 进度通知使用独立的低打扰渠道（shibei_ocr_progress），避免和结果抢占 ID 导致 HyperOS 吞掉横幅；
 * - 结果通知使用独立的高优先级渠道（shibei_ocr_results_v2），每次使用新 ID 触发响铃/横幅/震动；
 * - 点击成功通知通过 ?txn=<id> 深链直达对应账单详情。
 */
object NotificationHelper {

    private const val PROGRESS_CHANNEL_ID = "shibei_ocr_progress"
    private const val PROGRESS_CHANNEL_NAME = "识图上传进度"

    // 使用 v2 新建渠道，确保旧安装包升级后立即获得 IMPORTANCE_HIGH 横幅与提示音
    private const val RESULT_CHANNEL_ID = "shibei_ocr_results_v2"
    private const val RESULT_CHANNEL_NAME = "识图记账结果"

    private val mainHandler = Handler(Looper.getMainLooper())

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            if (manager.getNotificationChannel(PROGRESS_CHANNEL_ID) == null) {
                val progressChannel = NotificationChannel(
                    PROGRESS_CHANNEL_ID,
                    PROGRESS_CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_LOW,
                ).apply {
                    description = "后台上传账单截图时的静默进度提示"
                    setShowBadge(false)
                }
                manager.createNotificationChannel(progressChannel)
            }

            if (manager.getNotificationChannel(RESULT_CHANNEL_ID) == null) {
                val resultChannel = NotificationChannel(
                    RESULT_CHANNEL_ID,
                    RESULT_CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = "截屏分享自动识别的成功、重复与失败详细结果"
                    enableVibration(true)
                    setShowBadge(true)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                }
                manager.createNotificationChannel(resultChannel)
            }
        }
    }

    fun canPostNotifications(context: Context): Boolean {
        val managerEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled()
        if (!managerEnabled) return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun buildProgressNotification(context: Context, body: String): Notification {
        ensureChannels(context)
        return NotificationCompat.Builder(context, PROGRESS_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("拾贝记账 · 正在识别")
            .setContentText(body)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(0, 0, true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .build()
    }

    fun cancel(context: Context, notificationId: Int) {
        NotificationManagerCompat.from(context).cancel(notificationId)
    }

    fun showOcrResult(
        context: Context,
        notificationId: Int,
        title: String,
        body: String,
        tone: ResultTone = ResultTone.INFO,
        transactionId: String? = null,
    ) {
        ensureChannels(context)
        if (!canPostNotifications(context)) return

        val colorRes = when (tone) {
            ResultTone.SUCCESS -> R.color.shibei_ok
            ResultTone.DUPLICATE -> R.color.shibei_warn
            ResultTone.ERROR -> R.color.shibei_error
            ResultTone.INFO -> R.color.shibei_ink
        }

        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (!transactionId.isNullOrBlank()) {
                putExtra(MainActivity.EXTRA_TXN_ID, transactionId)
            }
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            notificationId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notification = NotificationCompat.Builder(context, RESULT_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(ContextCompat.getColor(context, colorRes))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().setBigContentTitle(title).bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setCategory(if (tone == ResultTone.ERROR) NotificationCompat.CATEGORY_ERROR else NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(context).notify(notificationId, notification)
    }

    fun showToast(context: Context, message: String, longDuration: Boolean = true) {
        val appCtx = context.applicationContext
        mainHandler.post {
            Toast.makeText(
                appCtx,
                message,
                if (longDuration) Toast.LENGTH_LONG else Toast.LENGTH_SHORT,
            ).show()
        }
    }
}
