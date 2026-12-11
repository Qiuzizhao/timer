# Timer iOS 发布

- App Store Connect 应用为 `6784273609`，bundle 为 `com.qiuzizhao.timer`。
- 本地 Xcode workspace 为 `ios/Timer.xcworkspace`，scheme 为 `Timer`。
- Apple team 为 `FAGAB6KML3`。API 私钥保留在用户配置目录，禁止提交。
- 使用原有 App Store Connect 应用；内部测试组保留，外部分发使用 Timer 自己的“外部测试”组，公开入口为 https://testflight.apple.com/join/dbZcpZgs 。

按照已确认的更新说明发布，源码与版本提交推送后再执行 prebuild。只有 iOS 发布时不另行发布 Android 安装包；源码构建号按发布技能规则同步递增。

```sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer CI=1 npx expo prebuild --platform ios
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer bash scripts/release-ios-local.sh --upload
```

脚本归档到 `.tmp/timer-ios-release-<version>/Timer-<version>-<build>.xcarchive`，导出并校验 App Store 分发签名与生产 APNs 权限，最终 IPA 复制到 `dist/ios/Timer-<version>-<build>.ipa`。可使用 `ASC_KEY_ID`、`ASC_ISSUER_ID`、`ASC_KEY_PATH` 和 `ITC_TEAM_ID` 指定已有发布身份。

`scripts/asc_testflight_fill.py` 仅提供按 Timer 的 `app.json` 查询应用的通用客户端，不包含其他 App 的描述或联系人写入流程。可供 `workschedule-app-release` 技能的 `testflight_release.py --app-repo <Timer绝对路径>` 使用。先确认目标组、公开链接和本次精确构建，再按已确认说明提交外部测试审核。

区分上传成功、处理成功、已提交外部审核和公开可安装。公开链接存在并不代表本次构建已经通过审核。发布后保存本次产物哈希、源码提交、上传日志及 ASC 状态，续发使用同一份已上传产物。

## App Store 正式商店审核

Timer 已有正式上架记录，应用 ID 为 `6784273609`。正式商店审核使用 `appStoreVersions` 和 `reviewSubmissions`，按用户指定渠道提交。

复用已上传并处理为 `VALID` 的精确构建，创建或恢复对应的正式版本，绑定 build，填写已确认的更新说明，核对原有描述、支持地址、截图、联系人及分级声明。正式版本的发布方式沿用 `AFTER_APPROVAL`。将版本加入审核提交后，通过 `submitted=true` 提交，并回查版本及审核提交状态。

恢复失败提交时，复用本次已创建的版本和审核草稿，依据 Apple 返回的具体缺失项修正。仅修改与实际功能一致的必要元数据。正式状态为 `WAITING_FOR_REVIEW` 时记录为已提交待审，审核通过前不报告为正式版已上线。
