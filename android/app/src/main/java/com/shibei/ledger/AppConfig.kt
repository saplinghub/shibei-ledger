package com.shibei.ledger

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * 本机安全配置存储：使用 EncryptedSharedPreferences 加密保存自部署服务器地址与访问密钥。
 * 绝不硬编码任何真实域名或凭据到源码中。
 */
class AppConfig(context: Context) {

    private val prefs: SharedPreferences = createEncryptedPrefs(context.applicationContext)

    var serverUrl: String
        get() = prefs.getString(KEY_SERVER_URL, "")?.trim()?.trimEnd('/') ?: ""
        set(value) {
            prefs.edit().putString(KEY_SERVER_URL, normalizeUrl(value)).apply()
        }

    var accessKey: String
        get() = prefs.getString(KEY_ACCESS_KEY, "")?.trim() ?: ""
        set(value) {
            prefs.edit().putString(KEY_ACCESS_KEY, value.trim()).apply()
        }

    /** true：小米截屏分享后后台静默入账并弹通知；false：识别后仅提示不自动跳过确认 */
    var silentShare: Boolean
        get() = prefs.getBoolean(KEY_SILENT_SHARE, true)
        set(value) {
            prefs.edit().putBoolean(KEY_SILENT_SHARE, value).apply()
        }

    fun isConfigured(): Boolean = serverUrl.startsWith("https://") && accessKey.length >= 16

    fun clear(): Unit {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val PREFS_NAME = "shibei_secure_config"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_ACCESS_KEY = "access_key"
        private const val KEY_SILENT_SHARE = "silent_share"

        fun normalizeUrl(raw: String): String {
            val trimmed = raw.trim().trimEnd('/')
            if (trimmed.isEmpty()) return ""
            return if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                trimmed
            } else {
                "https://$trimmed"
            }
        }

        private fun createEncryptedPrefs(context: Context): SharedPreferences {
            return try {
                buildEncryptedPrefs(context)
            } catch (_: Exception) {
                // 部分 Xiaomi / HyperOS 或重装后可能出现 Keystore 密钥异常，先清空旧密文再重试一次
                runCatching { context.deleteSharedPreferences(PREFS_NAME) }
                try {
                    buildEncryptedPrefs(context)
                } catch (_: Exception) {
                    // 最终兜底到应用私有 SharedPreferences，避免启动直接闪退
                    context.getSharedPreferences("${PREFS_NAME}_fallback", Context.MODE_PRIVATE)
                }
            }
        }

        private fun buildEncryptedPrefs(context: Context): SharedPreferences {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            return EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
        }
    }
}
