package com.shibei.ledger

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * 后台识图上传前台服务：
 * - 在小米 / HyperOS 上保持进程活跃直至 OCR 与入账响应返回；
 * - 使用独立进度通知 ID，完成后先撤下进度通知，再发出全新高优先级结果通知 + Toast 兜底；
 * - 所有并发/连续分享任务依次执行并在空闲时自动 stopSelf()。
 */
class OcrUploadService : Service() {

    private val executor = Executors.newSingleThreadExecutor()
    private val activeTasks = AtomicInteger(0)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val imageUri = extractUri(intent)
        if (imageUri == null) {
            if (activeTasks.get() == 0) stopSelf(startId)
            return START_NOT_STICKY
        }

        val config = AppConfig(this)
        if (!config.isConfigured()) {
            NotificationHelper.showToast(this, "拾贝记账：请先配置服务器地址与访问密钥")
            if (activeTasks.get() == 0) stopSelf(startId)
            return START_NOT_STICKY
        }

        NotificationHelper.ensureChannels(this)
        val progressNotif = NotificationHelper.buildProgressNotification(this, "正在压缩并上传账单截图…")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                PROGRESS_NOTIFICATION_ID,
                progressNotif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
            )
        } else {
            startForeground(PROGRESS_NOTIFICATION_ID, progressNotif)
        }

        val serverUrl = config.serverUrl
        val accessKey = config.accessKey
        val dryRun = !config.silentShare
        val resultNotifId = resultCounter.incrementAndGet()
        val appContext = applicationContext

        activeTasks.incrementAndGet()
        NotificationHelper.showToast(appContext, "拾贝记账：正在识别账单…", longDuration = false)

        executor.execute {
            try {
                val dataUrl = ApiClient.compressUriToDataUrl(appContext, imageUri)
                val res = ApiClient.uploadOcrImage(
                    serverUrl = serverUrl,
                    accessKey = accessKey,
                    imageDataUrl = dataUrl,
                    dryRun = dryRun,
                )

                val (title, body, tone) = when {
                    res.errorMessage != null -> Triple(
                        "拾贝记账 · 识别失败",
                        res.errorMessage,
                        ResultTone.ERROR,
                    )
                    res.duplicate -> Triple(
                        "拾贝记账 · 已拦截重复",
                        res.summary,
                        ResultTone.DUPLICATE,
                    )
                    res.saved -> Triple(
                        "拾贝记账 · 入账成功",
                        "${res.summary}\n点击查看账单详情",
                        ResultTone.SUCCESS,
                    )
                    else -> Triple(
                        "拾贝记账 · 预览结果",
                        res.summary,
                        ResultTone.INFO,
                    )
                }

                NotificationHelper.showOcrResult(
                    context = appContext,
                    notificationId = resultNotifId,
                    title = title,
                    body = body,
                    tone = tone,
                    transactionId = res.transactionId,
                )
                NotificationHelper.showToast(appContext, "$title：${res.summary}")
            } catch (e: Exception) {
                val detail = ApiClient.describeError(e)
                NotificationHelper.showOcrResult(
                    context = appContext,
                    notificationId = resultNotifId,
                    title = "拾贝记账 · 识别异常",
                    body = detail,
                    tone = ResultTone.ERROR,
                )
                NotificationHelper.showToast(appContext, "拾贝记账失败：$detail")
            } finally {
                if (activeTasks.decrementAndGet() <= 0) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    NotificationHelper.cancel(appContext, PROGRESS_NOTIFICATION_ID)
                    stopSelf()
                }
            }
        }

        return START_NOT_STICKY
    }

    override fun onDestroy() {
        executor.shutdown()
        super.onDestroy()
    }

    private fun extractUri(intent: Intent?): Uri? {
        if (intent == null) return null
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(EXTRA_IMAGE_URI, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(EXTRA_IMAGE_URI) as? Uri
        }
    }

    companion object {
        private const val EXTRA_IMAGE_URI = "extra_image_uri"
        private const val PROGRESS_NOTIFICATION_ID = 9001
        private val resultCounter = AtomicInteger(2000)

        fun enqueue(context: Context, imageUri: Uri) {
            val intent = Intent(context, OcrUploadService::class.java).apply {
                putExtra(EXTRA_IMAGE_URI, imageUri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            ContextCompat.startForegroundService(context, intent)
        }
    }
}
