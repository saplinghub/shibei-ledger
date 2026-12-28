package com.shibei.ledger

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class HealthCheckResult(
    val ok: Boolean,
    val message: String,
)

data class OcrImageResponse(
    val saved: Boolean,
    val duplicate: Boolean,
    val duplicateReason: String?,
    val summary: String,
    val transactionId: String?,
    val errorMessage: String? = null,
)

/**
 * 轻量 HTTP 客户端：仅使用标准 HttpURLConnection + 系统默认 TLS 证书校验（绝不绕过校验）。
 */
object ApiClient {

    private const val CONNECT_TIMEOUT_MS = 15_000
    private const val READ_TIMEOUT_MS = 45_000
    private const val MAX_IMAGE_WIDTH = 1600

    fun checkHealth(serverUrl: String): HealthCheckResult {
        val normalized = AppConfig.normalizeUrl(serverUrl)
        if (!normalized.startsWith("https://")) {
            return HealthCheckResult(false, "服务器地址须使用 HTTPS 协议")
        }
        return try {
            val conn = (URL("$normalized/api/health").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = 15_000
            }
            val code = conn.responseCode
            val body = readBody(conn)
            conn.disconnect()
            if (code in 200..299) {
                val json = JSONObject(body)
                val ready = json.optBoolean("ready", false)
                val db = json.optString("database", "unknown")
                if (ready) {
                    HealthCheckResult(true, "连接成功，服务就绪（数据库：$db）")
                } else {
                    HealthCheckResult(false, "服务已连通，但健康检查未就绪（database=$db）")
                }
            } else {
                HealthCheckResult(false, "连接失败（HTTP $code）")
            }
        } catch (e: Exception) {
            HealthCheckResult(false, "连接异常：${e.message ?: "请检查网络或域名"}")
        }
    }

    /** 将系统分享的图片 URI 读取并等比压缩为 <=1600px JPEG 的 data URL */
    fun compressUriToDataUrl(context: Context, uri: Uri): String {
        val tempFile = java.io.File(context.cacheDir, "ocr_tmp_${System.currentTimeMillis()}.img")
        try {
            val copied = context.contentResolver.openInputStream(uri)?.use { input ->
                tempFile.outputStream().use { output -> input.copyTo(output) }
            } ?: throw IllegalStateException("无法读取分享的图片（系统未授予读取权限）")
            if (copied <= 0L || tempFile.length() <= 0L) {
                throw IllegalStateException("分享的图片内容为空")
            }
            return compressFileToDataUrl(tempFile)
        } finally {
            runCatching { tempFile.delete() }
        }
    }

    /** 将本地临时图片文件等比压缩为 <=1600px JPEG 的 data URL（支持大分辨率降采样） */
    fun compressFileToDataUrl(file: java.io.File): String {
        if (!file.exists() || file.length() <= 0L) {
            throw IllegalStateException("临时图片文件不存在或为空")
        }
        val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, boundsOpts)
        if (boundsOpts.outWidth <= 0 || boundsOpts.outHeight <= 0) {
            throw IllegalStateException("无法解析图片格式（可能不受支持）")
        }

        var sampleSize = 1
        while (boundsOpts.outWidth / sampleSize > MAX_IMAGE_WIDTH * 2) {
            sampleSize *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        val raw = BitmapFactory.decodeFile(file.absolutePath, decodeOpts)
            ?: throw IllegalStateException("无法解码图片内容")

        val scaled = if (raw.width > MAX_IMAGE_WIDTH) {
            val ratio = MAX_IMAGE_WIDTH.toFloat() / raw.width.toFloat()
            val targetH = (raw.height * ratio).toInt().coerceAtLeast(1)
            Bitmap.createScaledBitmap(raw, MAX_IMAGE_WIDTH, targetH, true).also {
                if (it !== raw) raw.recycle()
            }
        } else {
            raw
        }

        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 85, out)
        scaled.recycle()
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        return "data:image/jpeg;base64,$b64"
    }

    /** 调用服务端 POST /api/transactions/ocr-image */
    fun uploadOcrImage(
        serverUrl: String,
        accessKey: String,
        imageDataUrl: String,
        dryRun: Boolean = false,
        allowDuplicate: Boolean = false,
    ): OcrImageResponse {
        val conn = (URL("${serverUrl.trimEnd('/')}/api/transactions/ocr-image").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
            setRequestProperty("Authorization", "Bearer $accessKey")
        }

        val payload = JSONObject().apply {
            put("imageBase64", imageDataUrl)
            put("dryRun", dryRun)
            put("allowDuplicate", allowDuplicate)
        }

        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
            writer.write(payload.toString())
            writer.flush()
        }

        val code = conn.responseCode
        val body = readBody(conn)
        conn.disconnect()

        val json = runCatching { JSONObject(body) }.getOrNull()
        if (code in 200..299 && json != null) {
            val saved = json.optBoolean("saved", false)
            val duplicate = json.optBoolean("duplicate", false)
            val reason = json.optString("duplicateReason", "").ifBlank { null }
            val summary = json.optString("summary", if (saved) "已成功入账" else "已完成识别")
            val txnId = json.optJSONObject("transaction")?.optString("id")?.ifBlank { null }
            return OcrImageResponse(
                saved = saved,
                duplicate = duplicate,
                duplicateReason = reason,
                summary = summary,
                transactionId = txnId,
            )
        }

        if (code == 409 && json != null) {
            return OcrImageResponse(
                saved = false,
                duplicate = true,
                duplicateReason = json.optString("duplicateReason", "similar"),
                summary = json.optString("summary", "检测到疑似重复账目，未自动写入"),
                transactionId = null,
            )
        }

        val errMsg = json?.optString("error")?.ifBlank { null } ?: when (code) {
            401 -> "访问密钥无效（HTTP 401），请在连接设置中核对 APP_ACCESS_KEY"
            400 -> "请求参数或 AI/OCR 配置有误（HTTP 400）"
            413 -> "截图体积过大（HTTP 413）"
            in 500..599 -> "服务端处理异常（HTTP $code），请查看容器日志"
            else -> "识别请求失败（HTTP $code）"
        }
        return OcrImageResponse(
            saved = false,
            duplicate = false,
            duplicateReason = null,
            summary = errMsg,
            transactionId = null,
            errorMessage = errMsg,
        )
    }

    fun describeError(e: Exception): String {
        val msg = e.message?.trim().orEmpty()
        return when (e) {
            is java.net.SocketTimeoutException -> "请求超时（识别超过 45 秒），请检查网络或 AI 接口响应速度"
            is java.net.UnknownHostException -> "无法解析服务器域名，请检查网络或服务器地址"
            is java.net.ConnectException -> "无法连接到服务器，请确认服务在线"
            is javax.net.ssl.SSLException -> "HTTPS 证书校验失败，请检查服务器证书是否有效"
            else -> if (msg.isNotEmpty()) msg else "请检查网络或服务器状态"
        }
    }

    private fun readBody(conn: HttpURLConnection): String {
        val stream = if (conn.responseCode in 200..399) conn.inputStream else conn.errorStream
        if (stream == null) return ""
        return BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
    }
}
