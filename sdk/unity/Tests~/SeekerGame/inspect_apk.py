#!/usr/bin/env python3
"""Inspect a built APK. This does not provision or attest device behavior."""
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess
import zipfile

project = Path(__file__).resolve().parent
apk = project / 'Build/azcade-sdk-verification.apk'
if not apk.is_file():
    raise SystemExit('No APK exists; no package/hash/certificate result can be reported.')
ssd = Path(os.environ['AZCADE_SSD_ROOT']).resolve()
sdk = ssd / '.unity-toolchain/Editors/6000.3.31f1/Unity.app/Contents/PlaybackEngines/AndroidPlayer/SDK'
build_tools = sdk / 'build-tools/36.0.0'
aapt = build_tools / 'aapt'
apksigner = build_tools / 'apksigner'
env = os.environ.copy()
env['JAVA_HOME'] = str(sdk.parent / 'OpenJDK')
badging = subprocess.check_output([str(aapt), 'dump', 'badging', str(apk)], env=env, text=True)
manifest = subprocess.check_output([str(aapt), 'dump', 'xmltree', str(apk), 'AndroidManifest.xml'], env=env, text=True)
signer = subprocess.check_output([str(apksigner), 'verify', '--print-certs', str(apk)], env=env, text=True)
package = re.search(r"package: name='([^']+)' versionCode='([^']+)'", badging)
certificate = re.search(r'Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]+)', signer)
if package is None or certificate is None:
    raise SystemExit('APK inspection did not yield the expected package/current signer fields.')
with zipfile.ZipFile(apk) as archive:
    names = archive.namelist()
    il2cpp_arm64 = 'lib/arm64-v8a/libil2cpp.so' in names
    abi = sorted({p.split('/')[1] for p in names if p.startswith('lib/') and len(p.split('/')) > 2})
result = {
    'sourceCommit': (project / 'Build/source-commit.txt').read_text().strip(),
    'package': package.group(1), 'versionCode': int(package.group(2)),
    'apkSha256': hashlib.file_digest(apk.open('rb'), 'sha256').hexdigest(),
    'signingCertificateSha256': certificate.group(1).lower(),
    'abis': abi, 'il2cppArm64': il2cpp_arm64,
    'gameDiscoveryIntent': 'com.azcade.GAME' in manifest,
    'gameScheme': 'azcade-game' in manifest,
    'broadVisibilityAbsent': 'android.permission.QUERY_ALL_PACKAGES' not in manifest,
    'nativeLoginBridgeDeclared': 'com.azcade.sdk.LoginBridgeActivity' in manifest,
    'catalogProvisioned': False, 'seekerAcceptance': 'NOT_RUN',
}
(project / 'Build/apk-identity.json').write_text(json.dumps(result, indent=2) + '\n')
(project / 'Build/merged-manifest.txt').write_text(manifest)
print(json.dumps(result, indent=2))
if not all(result[k] for k in ['il2cppArm64', 'gameDiscoveryIntent', 'gameScheme', 'broadVisibilityAbsent', 'nativeLoginBridgeDeclared']):
    raise SystemExit('APK structural acceptance failed. Inspect merged-manifest.txt.')
