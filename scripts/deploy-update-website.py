"""Publish the Timer download card without replacing concurrent portal edits."""
import argparse
import hashlib
from pathlib import Path
import shlex
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expected-index-sha256', required=True)
    args = parser.parse_args()
    base = Path('server/updates/web')
    stage = subprocess.check_output(['ssh', '-o', 'BatchMode=yes', 'seoul-codex', 'mktemp -d /tmp/timer-portal.XXXXXXXX'], text=True).strip()
    for path in ['index.html', 'assets/timer-download.js', 'assets/timer-icon.png']:
        subprocess.run(['scp', '-q', str(base / path), 'seoul-codex:' + stage + '/' + Path(path).name], check=True)
    script = '''import fcntl, hashlib, os, pathlib, shutil, sys, time
root=pathlib.Path('/var/www/app-updates'); stage=pathlib.Path(sys.argv[1]); expected=sys.argv[2]
with (root/'.portal-publish.lock').open('w') as lock:
 fcntl.flock(lock,fcntl.LOCK_EX)
 index=root/'index.html'
 if hashlib.sha256(index.read_bytes()).hexdigest()!=expected: raise SystemExit('Portal changed; merge current content before publishing')
 shutil.copy2(index,stage/'index.previous.html')
 for name in ['timer-download.js','timer-icon.png']:
  target=root/'assets'/name; tmp=target.with_name('.'+name+'.next'); shutil.copyfile(stage/name,tmp);tmp.chmod(0o644);os.replace(tmp,target)
 tmp=root/'.index.timer.next';shutil.copyfile(stage/'index.html',tmp);tmp.chmod(0o644);os.replace(tmp,index)
print('Published Timer download card; backup '+str(stage/'index.previous.html'))
'''
    command = 'sudo -n python3 -c ' + shlex.quote(script) + ' ' + shlex.quote(stage) + ' ' + shlex.quote(args.expected_index_sha256)
    subprocess.run(['ssh', '-o', 'BatchMode=yes', 'seoul-codex', command], check=True)
    for path in ['/', '/assets/timer-download.js', '/assets/timer-icon.png']:
        raw = subprocess.check_output(['curl', '-fsS', '--max-time', '30', 'https://updates.qiuzizhao.com' + path])
        expected = base / ('index.html' if path == '/' else path.lstrip('/'))
        if raw != expected.read_bytes(): raise SystemExit('Public portal verification failed: ' + path)
    print('Public Timer card and assets match local files')


if __name__ == '__main__':
    main()
