"""Verify a signed Timer APK and atomically publish its update manifest."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import tempfile

HOST = 'seoul-codex'
ROOT = '/var/www/app-updates/timer'
ORIGIN = 'https://updates.qiuzizhao.com'
CERT = '2e02814c13aa58db62c87b2c2cb63bc1f8b1029c7b0960e0528b651d88b98504'


def run(*args):
    return subprocess.check_output(args, text=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apk', required=True, type=Path)
    parser.add_argument('--note', required=True, action='append')
    args = parser.parse_args()
    apk = args.apk.resolve()
    sdk = Path(os.environ.get('ANDROID_HOME', str(Path.home() / 'Library/Android/sdk')))
    tools = sorted((sdk / 'build-tools').iterdir(), key=lambda p: tuple(int(n) for n in re.findall(r'\d+', p.name)))[-1]
    certificates = run(str(tools / 'apksigner'), 'verify', '--print-certs', str(apk))
    if 'Signer #1 certificate SHA-256 digest: ' + CERT not in certificates:
        raise SystemExit('APK does not use the existing Timer release certificate')
    badging = run(str(tools / 'aapt'), 'dump', 'badging', str(apk))
    match = re.search(r"package: name='com.qiuzizhao.timer' versionCode='(\d+)' versionName='([0-9.]+)'", badging)
    if not match or 'application-debuggable' in badging or "native-code: 'arm64-v8a'" not in badging:
        raise SystemExit('Unexpected APK package, architecture or debug flag')
    code, version = int(match[1]), match[2]
    size = apk.stat().st_size
    if not 0 < size <= 209715200 or len(args.note) > 20 or any(len(n) > 1000 for n in args.note):
        raise SystemExit('APK or release notes exceed the update limits')
    sha = hashlib.sha256(apk.read_bytes()).hexdigest()
    filename = f'Timer-{version}-{code}.apk'
    manifest = dict(packageName='com.qiuzizhao.timer', versionName=version, versionCode=code,
                    apkUrl=f'{ORIGIN}/timer/releases/{filename}', sha256=sha, size=size, notes=args.note)
    with tempfile.TemporaryDirectory(prefix='timer-release-') as local:
        metadata = Path(local) / 'latest.json'
        metadata.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
        stage = run('ssh', '-o', 'BatchMode=yes', HOST, 'mktemp -d /tmp/timer-publish.XXXXXXXX').strip()
        subprocess.run(['scp', '-q', str(apk), f'{HOST}:{stage}/{filename}'], check=True)
        subprocess.run(['scp', '-q', str(metadata), f'{HOST}:{stage}/latest.json'], check=True)
        prepare = f'''set -eu
mkdir -p {ROOT}/releases
printf '%s  %s\\n' {sha} {shlex.quote(stage+'/'+filename)} | sha256sum -c -
if test -e {ROOT}/releases/{filename}; then
  cmp {shlex.quote(stage+'/'+filename)} {ROOT}/releases/{filename}
else
  install -m 0644 {shlex.quote(stage+'/'+filename)} {ROOT}/releases/.{filename}.next
  mv {ROOT}/releases/.{filename}.next {ROOT}/releases/{filename}
fi
'''
        subprocess.run(['ssh', '-o', 'BatchMode=yes', HOST, 'sudo', '-n', 'bash', '-s'], input=prepare, text=True, check=True)
        downloaded = subprocess.check_output(['curl', '-fsS', '--max-time', '120', manifest['apkUrl']])
        if len(downloaded) != size or hashlib.sha256(downloaded).hexdigest() != sha:
            raise SystemExit('Public APK download does not match the signed local APK')
        # Recheck the live version while holding the publication lock.
        commit = '''import fcntl, json, os, pathlib, sys
root=pathlib.Path(sys.argv[1]); staged=pathlib.Path(sys.argv[2])
with (root/'.publish.lock').open('w') as lock:
 fcntl.flock(lock,fcntl.LOCK_EX)
 new=json.loads(staged.read_text()); target=root/'latest.json'
 if target.exists():
  old=json.loads(target.read_text())
  if old['versionCode']>new['versionCode'] or (old['versionCode']==new['versionCode'] and old!=new):
   raise SystemExit('Cannot replace an equal or newer release')
  (root/'latest.json.previous').write_bytes(target.read_bytes())
 next=root/'.latest.json.next'; next.write_bytes(staged.read_bytes()); next.chmod(0o644); os.replace(next,target)
'''
        command = 'sudo -n python3 -c ' + shlex.quote(commit) + ' ' + shlex.quote(ROOT) + ' ' + shlex.quote(stage+'/latest.json')
        subprocess.run(['ssh', '-o', 'BatchMode=yes', HOST, command], check=True)
        headers = Path(local) / 'headers'
        raw = subprocess.check_output(['curl', '-fsS', '--max-time', '30', '-D', str(headers), f'{ORIGIN}/timer/latest.json'])
        if 'no-store' not in headers.read_text().lower() or json.loads(raw) != manifest:
            raise SystemExit('Public manifest verification failed')
    destination = Path('dist/android/latest.json')
    destination.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
