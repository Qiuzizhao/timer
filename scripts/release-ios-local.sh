#!/usr/bin/env bash
# Archive Timer locally, export an App Store IPA, and optionally upload to TestFlight.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  '') upload=0 ;;
  --upload) upload=1 ;;
  *) echo 'Usage: bash scripts/release-ios-local.sh [--upload]' >&2; exit 1 ;;
esac
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
team_id="${ITC_TEAM_ID:-FAGAB6KML3}"
key_id="${ASC_KEY_ID:-8682S79457}"
issuer_id="${ASC_ISSUER_ID:-7b453933-e9a5-4686-b829-d27bb2dab40c}"
key_path="${ASC_KEY_PATH:-$HOME/.appstoreconnect/private_keys/AuthKey_${key_id}.p8}"
test -f "$key_path"
version=$(node -p 'require("./app.json").expo.version')
build_number=$(node -p 'require("./app.json").expo.ios.buildNumber')
release_dir="$PWD/.tmp/timer-ios-release-$version"
archive_path="$release_dir/Timer-$version-$build_number.xcarchive"
export_dir="$release_dir/export-$build_number"
mkdir -p "$release_dir" "$export_dir" dist/ios
python3 scripts/ios-hermes-runtime.py --prepare
xcodebuild -workspace ios/Timer.xcworkspace -scheme Timer -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive_path" \
  -derivedDataPath "$release_dir/DerivedData" \
  -allowProvisioningUpdates -authenticationKeyPath "$key_path" \
  -authenticationKeyID "$key_id" -authenticationKeyIssuerID "$issuer_id" \
  DEVELOPMENT_TEAM="$team_id" CODE_SIGN_STYLE=Automatic archive
python3 - "$export_dir/ExportOptions.plist" "$team_id" <<'PY'
import plistlib,sys
with open(sys.argv[1],'wb') as output:
 plistlib.dump(dict(method='app-store-connect',destination='export',teamID=sys.argv[2],signingStyle='automatic',uploadSymbols=True,manageAppVersionAndBuildNumber=False),output)
PY
xcodebuild -exportArchive -archivePath "$archive_path" -exportPath "$export_dir" \
  -exportOptionsPlist "$export_dir/ExportOptions.plist" -allowProvisioningUpdates \
  -authenticationKeyPath "$key_path" -authenticationKeyID "$key_id" -authenticationKeyIssuerID "$issuer_id"
ipa_path="$export_dir/Timer.ipa"
test -f "$ipa_path"
python3 scripts/ios-hermes-runtime.py --verify "$ipa_path"
verify_dir="$export_dir/verify"
mkdir -p "$verify_dir"
unzip -q -o "$ipa_path" -d "$verify_dir"
app_path="$verify_dir/Payload/Timer.app"
codesign --verify --deep --strict "$app_path"
codesign -d --entitlements :- "$app_path" > "$export_dir/entitlements.plist"
security cms -D -i "$app_path/embedded.mobileprovision" > "$export_dir/profile.plist"
python3 - "$app_path/Info.plist" "$export_dir/entitlements.plist" "$export_dir/profile.plist" "$version" "$build_number" "$team_id" <<'PY'
import plistlib,sys
from pathlib import Path
info,entitlements,profile=[plistlib.loads(Path(p).read_bytes()) for p in sys.argv[1:4]]
assert info['CFBundleIdentifier']=='com.qiuzizhao.timer'
assert info['CFBundleShortVersionString']==sys.argv[4]
assert info['CFBundleVersion']==sys.argv[5]
assert entitlements['com.apple.developer.team-identifier']==sys.argv[6]
assert entitlements['aps-environment']=='production'
assert entitlements.get('get-task-allow',False) is False
assert not profile.get('ProvisionedDevices')
print('Verified Timer distribution IPA',info['CFBundleShortVersionString'],info['CFBundleVersion'],sys.argv[6], 'APNs production')
PY
codesign -dvv "$app_path" 2>&1 | sed -n '/^Authority=/p'
cp "$ipa_path" "dist/ios/Timer-$version-$build_number.ipa"
shasum -a 256 "dist/ios/Timer-$version-$build_number.ipa"
if [ "$upload" = 1 ]; then
  env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u http_proxy -u https_proxy -u all_proxy \
    xcrun altool --upload-app -f "$ipa_path" -t ios --apiKey "$key_id" --apiIssuer "$issuer_id"
fi
