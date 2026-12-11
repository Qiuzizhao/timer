# Timer iOS 1.0.11（14）

本次更新说明已由用户确认。

1. 新增扫码遥控电脑计时器，支持开始、暂停、加减时长和大屏模式。
2. 遥控页简洁显示开始时间和预计结束时间，切回 App 后自动重连，返回本地计时器后保留配对。
3. 优化备用提醒，计时过程中调整静音设置后同步更新通知声音。

## 发布记录

- App Store Connect 应用为 `6784273609`，bundle 为 `com.qiuzizhao.timer`，team 为 `FAGAB6KML3`。
- 本地归档、导出、分发签名、生产 APNs 权限和 Hermes Release 引擎校验通过。
- 上传返回 `UPLOAD SUCCEEDED with no errors`，构建处理状态为 `VALID`。
- 已加入 Timer 的“外部测试”组，已启用审核通过后自动通知。
- 外部状态为 `WAITING_FOR_BETA_REVIEW`，审核提交状态为 `WAITING_FOR_REVIEW`。本记录不表示新构建已公开可安装。
- TestFlight 入口为 https://testflight.apple.com/join/dbZcpZgs ，审核通过后可外部安装。
- 类型检查、Lint、计时与通知回归通过。本次没有重新执行实体 iPhone 安装测试。

构建来源、产物哈希、归档和 IPA 路径见 [发布元数据](ios-1.0.11-14.json)。归档可再次导出。App Store 分发 IPA 需通过 TestFlight 或 App Store 安装。

源码按发布技能规则将 iOS build 和 Android code 同步为 14，本次仅分发 iOS。Android 更新站继续使用已发布的 1.0.11（13），网站与后台没有重新部署。
