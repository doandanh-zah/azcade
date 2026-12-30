#!/usr/bin/env python3
"""SSD-only host runner. No production credentials or automatic login activation."""
import argparse
import json
import os
from pathlib import Path
import secrets
import subprocess

project = Path(__file__).resolve().parent
sdk = project.parent.parent
parser = argparse.ArgumentParser()
parser.add_argument('step', choices=['prepare', 'tests', 'build'])
args = parser.parse_args()
ssd = Path(os.environ['AZCADE_SSD_ROOT']).resolve()
project.relative_to(ssd)
tools = ssd / '.unity-toolchain'
editor = tools / 'Editors/6000.3.31f1/Unity.app/Contents/MacOS/Unity'
for folder in ['UPM', 'Temp', 'Gradle', 'Signing']:
    (tools / folder).mkdir(parents=True, exist_ok=True)
(project / 'Build').mkdir(exist_ok=True)
(project / 'Packages').mkdir(exist_ok=True)
(project / 'Packages/manifest.json').write_text(json.dumps({
    'dependencies': {
        'com.azcade.sdk': 'file:' + str(sdk),
        'com.unity.test-framework': '1.3.9',
        'com.unity.modules.imgui': '1.0.0',
        'com.unity.modules.jsonserialize': '1.0.0',
        'com.unity.modules.androidjni': '1.0.0',
        'com.unity.modules.unitywebrequest': '1.0.0',
    }, 'testables': ['com.azcade.sdk']
}, indent=2) + '\n')
if not editor.is_file():
    raise SystemExit('Unity Editor is not installed yet. No compilation or build was run.')
env = os.environ.copy()
env.update(TMPDIR=str(tools / 'Temp'), UPM_CACHE_ROOT=str(tools / 'UPM'),
           GRADLE_USER_HOME=str(tools / 'Gradle'))
password_path = tools / 'Signing/verification-password'
if not password_path.exists():
    descriptor = os.open(password_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'w') as handle:
        handle.write(secrets.token_urlsafe(32))
env['AZCADE_VERIFY_KEY_PASSWORD'] = password_path.read_text()
keystore = tools / 'Signing/verification.keystore'
env['AZCADE_VERIFY_KEYSTORE'] = str(keystore)
if not keystore.exists():
    subprocess.run(['keytool', '-genkeypair', '-keystore', str(keystore),
        '-storepass:env', 'AZCADE_VERIFY_KEY_PASSWORD', '-keypass:env', 'AZCADE_VERIFY_KEY_PASSWORD',
        '-alias', 'azcade-sdk-verification', '-keyalg', 'RSA', '-keysize', '3072',
        '-validity', '3650', '-dname', 'CN=AZCADE SDK Verification', '-noprompt'],
        env=env, check=True, stdout=subprocess.DEVNULL)
command = [str(editor), '-batchmode', '-nographics', '-projectPath', str(project),
           '-buildTarget', 'Android', '-logFile', str(project / ('Build/' + args.step + '.log'))]
if args.step == 'tests':
    command += ['-runTests', '-testPlatform', 'EditMode', '-testResults', str(project / 'Build/EditMode.xml')]
else:
    command += ['-quit', '-executeMethod', 'VerificationBuild.' + ('Prepare' if args.step == 'prepare' else 'BuildApk')]
if args.step == 'build':
    dirty = subprocess.check_output(['git', 'status', '--porcelain', '--', str(sdk)], cwd=project, text=True)
    if dirty.strip():
        raise SystemExit('Commit all relevant SDK/game source and generated metadata before a reproducible APK build.')
    source = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=project, text=True).strip()
    (project / 'Build/source-commit.txt').write_text(source + '\n')
result = subprocess.run(command, env=env, cwd=project)
print('Unity', args.step, 'exit', result.returncode)
raise SystemExit(result.returncode)
