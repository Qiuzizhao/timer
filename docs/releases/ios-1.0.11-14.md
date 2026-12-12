# Timer iOS 1.0.11（14）

## 当前分发状态（2026-12-12）

北京时间 2026 年 12 月 12 日 18:31 回查 Apple：正式审核已完成，审核项为 `APPROVED`，正式版本为 `READY_FOR_SALE` / `READY_FOR_DISTRIBUTION`，仍绑定原构建 14。

- 原设置为 `AFTER_APPROVAL`，Apple 已自动发布，无需再次手动放行。本次没有重新打包、上传或提交审核。
- 美国区公开商店接口已返回 1.0.11，当前版本发布时间为 `2026-12-11T20:17:53Z`，即北京时间 12 月 12 日 04:17:53。[App Store 下载](https://apps.apple.com/us/app/id6784273609)。
- 已选择的 175 个地区中，174 个内容状态为 `AVAILABLE`。中国大陆区为 `ICP_NUMBER_MISSING`；国区公开查询返回 0 条结果，需补齐 Apple 要求的备案资料后才能在国区分发。本次保留既有地区设置。
- TestFlight 审核为 `APPROVED`，构建外部状态为 `BETA_APPROVED`，仍在已开启公开链接的外部测试组中。此状态与正式商店分发分别记录，本次未另行操作测试渠道或宣称其已进入外部测试。

本次更新说明已由用户确认。

1. 新增扫码遥控电脑计时器，支持开始、暂停、加减时长和大屏模式。
2. 遥控页简洁显示开始时间和预计结束时间，切回 App 后自动重连，返回本地计时器后保留配对。
3. 优化备用提醒，计时过程中调整静音设置后同步更新通知声音。

## TestFlight 提交时记录

- App Store Connect 应用为 `6784273609`，bundle 为 `com.qiuzizhao.timer`，team 为 `FAGAB6KML3`。
- 本地归档、导出、分发签名、生产 APNs 权限和 Hermes Release 引擎校验通过。
- 上传返回 `UPLOAD SUCCEEDED with no errors`，构建处理状态为 `VALID`。
- 已加入 Timer 的“外部测试”组，已启用审核通过后自动通知。
- 外部状态为 `WAITING_FOR_BETA_REVIEW`，审核提交状态为 `WAITING_FOR_REVIEW`。本记录不表示新构建已公开可安装。
- TestFlight 入口为 https://testflight.apple.com/join/dbZcpZgs ，审核通过后可外部安装。
- 类型检查、Lint、计时与通知回归通过。本次没有重新执行实体 iPhone 安装测试。

构建来源、产物哈希、归档和 IPA 路径见 [发布元数据](ios-1.0.11-14.json)。归档可再次导出。App Store 分发 IPA 需通过 TestFlight 或 App Store 安装。

源码按发布技能规则将 iOS build 和 Android code 同步为 14，本次仅分发 iOS。Android 更新站继续使用已发布的 1.0.11（13），网站与后台没有重新部署。

## App Store 正式审核提交记录

2026 年 12 月 11 日 16:02（Asia/Shanghai），复用同一份 1.0.11（14）构建提交正式 App Store 审核，没有重新打包或上传。

- 正式版本 ID 为 `25b5a50b-6572-44f9-bffd-b2e7cddeea43`，审核提交 ID 为 `3489ae82-fd05-48d7-a5e7-686c20e5786a`。
- 提交时正式版本和审核提交均为 `WAITING_FOR_REVIEW`。
- 发布方式为 `AFTER_APPROVAL`，审核通过后自动发布。
- 使用已确认的三条更新说明，沿用原有商店描述、支持地址、iPhone/iPad 截图和审核联系人。
- Apple 提交校验要求补齐新增的社交媒体分级项；按照 Timer 不含社交媒体功能的实际情况，将新草稿的 `socialMedia` 设置为 `false`，其余原有分级声明保留。

正式审核的实际状态保存在同一份发布元数据的 `appStore` 字段中。
