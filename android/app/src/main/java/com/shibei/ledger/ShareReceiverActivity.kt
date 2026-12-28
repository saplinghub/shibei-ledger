package com.shibei.ledger

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * 透明分享接收器：专为小米 / HyperOS 截屏分享面板设计。
 * 收到 ACTION_SEND（图片类型）后直接在后台压缩图片并调用 /api/transactions/ocr-image，
 * 完成后弹 Toast + 系统通知（点击通知直达对应账单详情 ?txn=<id>），不打断用户当前应用。
 */
class ShareReceiverActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val config = AppConfig(this)
        if (!config.isConfigured()) {
            Toast.makeText(this, "请先打开拾贝记账配置服务器地址与访问密钥", Toast.LENGTH_LONG).show()
            startActivity(Intent(this, SetupActivity::class.java))
            finish()
            return
        }

        val imageUri = extractImageUri(intent)
        if (imageUri == null) {
            Toast.makeText(this, "未读取到分享的图片", Toast.LENGTH_SHORT).show()
            finish()
            return
        }

        val appContext = applicationContext
        val notificationId = notifCounter.incrementAndGet()
        val serverUrl = config.serverUrl
        val accessKey = config.accessKey
        val dryRun = !config.silentShare

        Toast.makeText(appContext, "拾贝记账：正在识别账单…", Toast.LENGTH_SHORT).show()
        NotificationHelper.showOcrResult(
            context = appContext,
            notificationId = notificationId,
            title = "拾贝记账 · 正在识别",
            body = "正在上传截图并解析账单信息…",
        )

        thread {
            try {
                val dataUrl = ApiClient.compressUriToDataUrl(appContext, imageUri)
                val res = ApiClient.uploadOcrImage(
                    serverUrl = serverUrl,
                    accessKey = accessKey,
                    imageDataUrl = dataUrl,
                    dryRun = dryRun,
                )

                val (title, body) = when {
                    res.errorMessage != null -> "拾贝记账 · 识别失败" to res.errorMessage
                    res.duplicate -> "拾贝记账 · 疑似重复" to res.summary
                    res.saved -> "拾贝记账 · 已入账" to res.summary
                    else -> "拾贝记账 · 预览识别结果" to res.summary
                }

                NotificationHelper.showOcrResult(
                    context = appContext,
                    notificationId = notificationId,
                    title = title,
                    body = body,
                    transactionId = res.transactionId,
                )
            } catch (e: Exception) {
                NotificationHelper.showOcrResult(
                    context = appContext,
                    notificationId = notificationId,
                    title = "拾贝记账 · 识别异常",
                    body = e.message ?: "请检查网络或服务器状态",
                )
            }
        }

        // 立刻结束透明 Activity，用户继续停留在微信 / 支付宝 / 相册
        finish()
    }

    private fun extractImageUri(intent: Intent?): Uri? {
        if (intent?.action != Intent.ACTION_SEND) return null
        val streamUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
        }
        if (streamUri != null) return streamUri
        val clip = intent.clipData
        if (clip != null && clip.itemCount > 0) {
            return clip.getItemAt(0).uri
        }
        return null
    }

    companion object {
        private val notifCounter = AtomicInteger(1000)
    }
}
