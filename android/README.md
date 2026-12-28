# 拾贝记账 Android 客户端（Kotlin 轻量壳）

专为小米 / HyperOS 等 Android 设备提供系统级 `ACTION_SEND (image/*)` 分享接收能力，截屏后无需经过浏览器即可静默识别并入账。

## 核心特性

- **系统级截屏分享秒记**：在微信/支付宝账单截屏后点击「分享 → 拾贝记账」，后台自动压缩图片至 `≤ 1600px` JPEG 并调用 `POST /api/transactions/ocr-image`。
- **静默入账 + 系统通知直达**：完成后弹出系统通知显示记账摘要（重复订单/疑似重复会单独提示）；点击通知通过 `?txn=<id>` 直接打开对应账单详情。
- **全量复用自部署 Web UI**：主界面为安全 WebView 容器，自动同步最新前端（含经典小票 / 柔和纸感 / 现代卡片多风格），改网页无需重打 APK。
- **安全存储**：服务器地址与 `APP_ACCESS_KEY` 仅保存在本机 `EncryptedSharedPreferences`，源码与仓库不含任何真实地址或密钥；严格校验证书、禁止明文 HTTP。
- **快捷入口**：长按桌面图标可直达「连接设置」修改域名、密钥或切换「静默入账」开关。

## 首次使用（小米 / HyperOS）

1. 安装 APK 后打开「拾贝记账」。
2. 填入你的自部署 HTTPS 地址与 `APP_ACCESS_KEY`，点击「测试连接」确认就绪后「保存并进入」。
3. 授予通知权限（用于在后台接收识图入账结果）。
4. 建议在小米系统设置中将「拾贝记账」设为**自启动 / 省电无限制**，避免后台上传刚被触发时被系统冻结。

## 本地 / 云端构建

需要 OpenJDK 17+ 与 Android SDK（`compileSdk 35`）：

```bash
cd android
gradle assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

正式发布请自行在本地配置签名 keystore（`*.jks` / `*.keystore` / `keystore.properties` 已被 `.gitignore` 忽略，**严禁提交到仓库**）。
