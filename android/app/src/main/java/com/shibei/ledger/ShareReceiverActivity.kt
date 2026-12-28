package com.shibei.ledger

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import java.io.File
import kotlin.concurrent.thread

/**
 * 透明分享接收器：专为小米 / HyperOS 截屏分享面板设计。
 * 在 Activity 仍持有系统临时授权期间立即将图片单次拷贝到私有缓存文件，
 * 再转交 OcrUploadService 前台服务上传，彻底避免跨组件丢失 content:// 读取权限。
 */
class ShareReceiverActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val config = AppConfig(this)
        if (!config.isConfigured()) {
            NotificationHelper.showToast(this, "请先打开拾贝记账配置服务器地址与访问密钥")
            startActivity(Intent(this, SetupActivity::class.java))
            finish()
            return
        }

        val imageUri = extractImageUri(intent)
        if (imageUri == null) {
            NotificationHelper.showToast(this, "拾贝记账：未读取到分享的图片")
            finish()
            return
        }

        val cachedFile = try {
            copySharedImageToCache(imageUri)
        } catch (e: Exception) {
            val detail = e.message?.takeIf { it.isNotBlank() } ?: "无法读取分享的图片"
            NotificationHelper.showOcrResult(
                context = applicationContext,
                notificationId = (System.currentTimeMillis() % 100_000).toInt(),
                title = "拾贝记账 · 读取图片失败",
                body = detail,
                tone = ResultTone.ERROR,
            )
            NotificationHelper.showToast(applicationContext, "拾贝记账：$detail")
            finish()
            return
        }

        try {
            OcrUploadService.enqueueFile(this, cachedFile)
        } catch (_: Exception) {
            // 极端情况下前台服务受限时降级为直接上传 + 结果通知 + Toast 兜底
            val appContext = applicationContext
            val serverUrl = config.serverUrl
            val accessKey = config.accessKey
            val dryRun = !config.silentShare
            NotificationHelper.showToast(appContext, "拾贝记账：正在识别账单…", longDuration = false)
            thread {
                try {
                    val dataUrl = ApiClient.compressFileToDataUrl(cachedFile)
                    val res = ApiClient.uploadOcrImage(
                        serverUrl = serverUrl,
                        accessKey = accessKey,
                        imageDataUrl = dataUrl,
                        dryRun = dryRun,
                    )
                    val (title, body, tone) = when {
                        res.errorMessage != null -> Triple("拾贝记账 · 识别失败", res.errorMessage, ResultTone.ERROR)
                        res.duplicate -> Triple("拾贝记账 · 已拦截重复", res.summary, ResultTone.DUPLICATE)
                        res.saved -> Triple("拾贝记账 · 入账成功", "${res.summary}\n点击查看账单详情", ResultTone.SUCCESS)
                        else -> Triple("拾贝记账 · 预览结果", res.summary, ResultTone.INFO)
                    }
                    NotificationHelper.showOcrResult(
                        context = appContext,
                        notificationId = (System.currentTimeMillis() % 100_000).toInt(),
                        title = title,
                        body = body,
                        tone = tone,
                        transactionId = res.transactionId,
                    )
                    NotificationHelper.showToast(appContext, "$title：${res.summary}")
                } catch (err: Exception) {
                    val detail = ApiClient.describeError(err)
                    NotificationHelper.showOcrResult(
                        context = appContext,
                        notificationId = (System.currentTimeMillis() % 100_000).toInt(),
                        title = "拾贝记账 · 识别异常",
                        body = detail,
                        tone = ResultTone.ERROR,
                    )
                    NotificationHelper.showToast(appContext, "拾贝记账失败：$detail")
                } finally {
                    runCatching { cachedFile.delete() }
                }
            }
        }

        // 拷贝已完成，立刻结束透明 Activity，用户继续停留在微信 / 支付宝 / 相册
        finish()
    }

    private fun copySharedImageToCache(uri: Uri): File {
        val dir = File(cacheDir, "shared_ocr").apply { mkdirs() }
        val target = File(dir, "img_${System.currentTimeMillis()}.tmp")
        val bytes = contentResolver.openInputStream(uri)?.use { input ->
            target.outputStream().use { output -> input.copyTo(output) }
        } ?: run {
            runCatching { target.delete() }
            throw IllegalStateException("无法读取分享的图片（系统未授予读取权限）")
        }
        if (bytes <= 0L || target.length() <= 0L) {
            runCatching { target.delete() }
            throw IllegalStateException("分享的图片内容为空")
        }
        return target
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
}
