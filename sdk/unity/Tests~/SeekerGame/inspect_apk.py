#!/usr/bin/env python3
"""Inspect a built APK. This does not provision or attest device behavior."""
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess
import zipfile
import xml.etree.ElementTree as ET

project = Path(__file__).resolve().parent
apk = project / 'Build/azcade-sdk-verification.apk'
if not apk.is_file():
    raise SystemExit('No APK exists; no package/hash/certificate result can be reported.')
ssd = Path(os.environ['AZCADE_SSD_ROOT']).resolve()
version_root = ssd / '.unity-toolchain/Editors/6000.3.31f1'
engine = version_root / 'PlaybackEngines/AndroidPlayer'
if not engine.is_dir(): engine = version_root / 'Unity.app/Contents/PlaybackEngines/AndroidPlayer'
sdk = engine / 'SDK'
build_tools = sdk / 'build-tools/36.0.0'
aapt = build_tools / 'aapt'
apksigner = build_tools / 'apksigner'
env = os.environ.copy()
env['JAVA_HOME'] = str(sdk.parent / 'OpenJDK')
badging = subprocess.check_output([str(aapt), 'dump', 'badging', str(apk)], env=env, text=True)
manifest = subprocess.check_output([str(aapt), 'dump', 'xmltree', str(apk), 'AndroidManifest.xml'], env=env, text=True)
signer = subprocess.check_output([str(apksigner), 'verify', '--print-certs', str(apk)], env=env, text=True)
package = re.search(r"package: name='([^']+)' versionCode='([^']+)'", badging)
certificates = re.findall(r'Signer #[0-9]+ certificate SHA-256 digest: ([0-9a-fA-F]+)', signer)
certificate = re.search(r'Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]+)', signer)
if len(certificates) != 1: raise SystemExit('V1 acceptance requires exactly one current signer.')
if package is None or certificate is None:
    raise SystemExit('APK inspection did not yield the expected package/current signer fields.')
with zipfile.ZipFile(apk) as archive:
    names = archive.namelist()
    il2cpp_arm64 = 'lib/arm64-v8a/libil2cpp.so' in names
    abi = sorted({p.split('/')[1] for p in names if p.startswith('lib/') and len(p.split('/')) > 2})
# Reconstruct the binary-XML tree emitted by aapt, preserving component/filter structure.
stack = []; root = None
for line in manifest.splitlines():
    stripped = line.lstrip(); depth = len(line) - len(stripped)
    if stripped.startswith('E: '):
        node = ET.Element(stripped[3:].split()[0])
        while stack and stack[-1][0] >= depth: stack.pop()
        if stack: stack[-1][1].append(node)
        else: root = node
        stack.append((depth, node))
    elif stripped.startswith('A: ') and stack:
        match = re.match(r'A: ([^ (]+)(?:\([^)]*\))?=(.*)', stripped)
        if match:
            name, raw = match.groups()
            value = re.match(r'"([^"`]*)"', raw)
            stack[-1][1].set(name, value.group(1) if value else raw)
if root is None: raise SystemExit('Cannot parse final merged manifest.')
config = (project / 'Assets/Resources/AzcadeConfig.asset').read_text()
host_match = re.search(r'^  GameSlug: ([a-z0-9-]+)$', config, re.MULTILINE)
if host_match is None: raise SystemExit('Cannot verify configured game host.')
expected_host = host_match.group(1)
game_match = re.search(r'^  GameID: ([0-9a-fA-F-]+)$', config, re.MULTILINE)
if game_match is None: raise SystemExit('Cannot extract built GameID.')
filters = root.findall('.//activity/intent-filter')
def names(filter_node, tag): return {n.get('android:name') for n in filter_node.findall(tag)}
discovery = any('com.azcade.GAME' in names(f, 'action') and 'android.intent.category.DEFAULT' in names(f, 'category') for f in filters)
deep_link = any('android.intent.action.VIEW' in names(f, 'action') and
    {'android.intent.category.DEFAULT', 'android.intent.category.BROWSABLE'} <= names(f, 'category') and
    any(d.get('android:scheme') == 'azcade-game' and d.get('android:host') == expected_host for d in f.findall('data')) for f in filters)
bridges = [a for a in root.findall('.//activity') if a.get('android:name') == 'com.azcade.sdk.LoginBridgeActivity']
bridge_private = len(bridges) == 1 and bridges[0].get('android:exported') in ['false', '(type 0x12)0x0']
result = {
    'sourceCommit': (project / 'Build/source-commit.txt').read_text().strip(),
    'package': package.group(1), 'versionCode': int(package.group(2)),
    'apkSha256': hashlib.file_digest(apk.open('rb'), 'sha256').hexdigest(),
    'signingCertificateSha256': certificate.group(1).lower(),
    'abis': abi, 'il2cppArm64': il2cpp_arm64,
    'gameDiscoveryIntent': discovery,
    'gameScheme': deep_link,
    'configuredGameHost': expected_host,
    'configuredGameId': game_match.group(1),
    'broadVisibilityAbsent': 'android.permission.QUERY_ALL_PACKAGES' not in manifest,
    'nativeLoginBridgeDeclared': bridge_private,
    'catalogProvisioned': False, 'seekerAcceptance': 'NOT_RUN',
}
(project / 'Build/apk-identity.json').write_text(json.dumps(result, indent=2) + '\n')
(project / 'Build/merged-manifest.txt').write_text(manifest)
print(json.dumps(result, indent=2))
if not all(result[k] for k in ['il2cppArm64', 'gameDiscoveryIntent', 'gameScheme', 'broadVisibilityAbsent', 'nativeLoginBridgeDeclared']):
    raise SystemExit('APK structural acceptance failed. Inspect merged-manifest.txt.')
