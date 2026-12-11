# Timer 安卓应用内更新

更新服务沿用 SuperMe 系列 ToDo 的实现和下载站点，Timer 使用独立目录。

- 下载入口为 https://updates.qiuzizhao.com/ 。
- 版本接口为 https://updates.qiuzizhao.com/timer/latest.json 。
- APK 位于 `/timer/releases/Timer-<versionName>-<versionCode>.apk`。
- 源站为 `seoul-codex` 的 `/var/www/app-updates/timer`。

App 启动后延迟两秒检查，回到前台时也会检查。同一进程成功检查间隔六小时。自动检查失败时保持静默，计时运行中不自动弹窗。主页底部显示原生安装版本，点击“检查更新”可主动重查。选择“稍后”会忽略该版本的自动提醒。

下载显示进度，支持取消、重试。安装前核对大小、SHA-256、包名、版本、最低系统要求及现有签名。安装来源授权由 Android 系统完成，授权后返回并点击“继续安装”。安装确认也由系统展示。

1.0.9（11）首次加入更新功能。更早的正式版需要手动安装一次该版本，此后可在应用内升级。模拟器使用的本地测试包通常采用调试签名，不能覆盖正式签名包。

iOS 不加载 APK 更新模块。

## 本地打包

Timer 使用现有 EAS Android 证书，SHA-256 指纹为 `2e02814c13aa58db62c87b2c2cb63bc1f8b1029c7b0960e0528b651d88b98504`。私有密钥和密码只保存在用户配置目录，禁止提交。

默认配置文件为 `$HOME/.config/timer/android/signing.properties`，可用 `TIMER_ANDROID_SIGNING_PROPERTIES` 指定其他位置。文件应包含 `storeFile`、`storePassword`、`keyAlias`、`keyPassword`。缺少正式签名配置时，Release 构建会停止。

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME="$HOME/Library/Android/sdk"
bash scripts/build-android-local.sh
```

产物为 `dist/android/Timer-<版本>-<构建号>-arm64.apk`。构建后通过 `npm run typecheck`、`npm run lint`、`npm run test:timer` 和 `npm run test:updates` 检查，并使用独立模拟器验证更新。

## 发布

```sh
python3 scripts/publish-android.py \
  --apk dist/android/Timer-1.0.9-11-arm64.apk \
  --note '本次更新说明'
```

脚本核对原始正式签名、原生版本和 ARM64 架构，发布版本化文件，完整下载公网 APK 核对哈希后，原子替换 `latest.json`。禁止回退构建号、同构建号替换不同内容的 APK。更新 JSON 使用 no-store，APK 使用长期不可变缓存。

发布下载首页前，先读取线上最新首页，只追加 Timer 卡片和专属资产。`scripts/deploy-update-website.py --expected-index-sha256 <已核对首页哈希>` 会在锁内再次检查首页，保留旧版备份，防止覆盖其他应用刚发布的内容。

原生模块、安装权限和 FileProvider 由 Expo 插件 `plugins/with-android-updates.js` 生成。原生模板位于 `plugins/native/TimerUpdates.kt`，重复 prebuild 不会丢失集成。
