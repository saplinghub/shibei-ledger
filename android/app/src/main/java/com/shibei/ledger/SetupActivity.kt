package com.shibei.ledger

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.shibei.ledger.databinding.ActivitySetupBinding
import kotlin.concurrent.thread

/**
 * 服务器与访问密钥配置页（首次启动或通过桌面图标长按快捷方式进入）。
 */
class SetupActivity : AppCompatActivity() {

    private lateinit var binding: ActivitySetupBinding
    private lateinit var config: AppConfig

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { refreshNotificationStatus() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivitySetupBinding.inflate(layoutInflater)
        setContentView(binding.root)

        config = AppConfig(this)
        NotificationHelper.ensureChannels(this)

        binding.inputServerUrl.setText(config.serverUrl)
        binding.inputAccessKey.setText(config.accessKey)
        binding.switchSilentShare.isChecked = config.silentShare

        binding.btnNotifAction.setOnClickListener { onNotifActionClick() }
        binding.btnTest.setOnClickListener { testConnection() }
        binding.btnSave.setOnClickListener { saveAndEnter() }
        refreshNotificationStatus()
    }

    override fun onResume() {
        super.onResume()
        refreshNotificationStatus()
    }

    private fun refreshNotificationStatus() {
        val enabled = NotificationHelper.canPostNotifications(this)
        if (enabled) {
            binding.notifStatusText.text = "系统通知：已开启（可接收成功/重复/失败横幅）"
            binding.notifStatusText.setTextColor(ContextCompat.getColor(this, R.color.shibei_ok))
            binding.btnNotifAction.text = "测试通知"
        } else {
            binding.notifStatusText.text = "系统通知：未开启（无法弹出入账结果）"
            binding.notifStatusText.setTextColor(ContextCompat.getColor(this, R.color.shibei_error))
            binding.btnNotifAction.text = "去开启"
        }
    }

    private fun onNotifActionClick() {
        if (NotificationHelper.canPostNotifications(this)) {
            NotificationHelper.showOcrResult(
                context = this,
                notificationId = 8888,
                title = "拾贝记账 · 测试通知",
                body = "系统通知工作正常！后续分享截图入账后，这里会展示详细成功或失败原因。",
                tone = ResultTone.SUCCESS,
            )
            NotificationHelper.showToast(this, "已发送测试通知，请查看顶部横幅或通知栏", longDuration = false)
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
            }
            runCatching { startActivity(intent) }
        }
    }

    private fun testConnection() {
        val url = AppConfig.normalizeUrl(binding.inputServerUrl.text?.toString().orEmpty())
        if (url.isEmpty()) {
            showStatus("请先填写服务器 HTTPS 地址", isError = true)
            return
        }
        binding.btnTest.isEnabled = false
        showStatus("正在测试连接…", isError = false)
        thread {
            val result = ApiClient.checkHealth(url)
            runOnUiThread {
                binding.btnTest.isEnabled = true
                showStatus(result.message, isError = !result.ok)
            }
        }
    }

    private fun saveAndEnter() {
        val url = AppConfig.normalizeUrl(binding.inputServerUrl.text?.toString().orEmpty())
        val key = binding.inputAccessKey.text?.toString()?.trim().orEmpty()

        if (!url.startsWith("https://")) {
            showStatus("为了密钥安全，请使用 https:// 开头的地址", isError = true)
            return
        }
        if (key.length < 16) {
            showStatus("访问密钥长度至少需要 16 位", isError = true)
            return
        }

        config.serverUrl = url
        config.accessKey = key
        config.silentShare = binding.switchSilentShare.isChecked

        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
        }
        startActivity(intent)
        finish()
    }

    private fun showStatus(text: String, isError: Boolean) {
        binding.statusText.visibility = View.VISIBLE
        binding.statusText.text = text
        binding.statusText.setTextColor(
            ContextCompat.getColor(this, if (isError) R.color.shibei_error else R.color.shibei_ok),
        )
    }
}
