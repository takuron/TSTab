"""从正式 build 归档扩展及对应工作区源码快照，不触发联网或修改 build。"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
import zipfile
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output-dir', type=Path,
                    help='归档输出目录，默认按版本和商店存放；已有发行文件时拒绝覆盖')
parser.add_argument('--store', choices=['edge', 'chrome', 'firefox'], default='edge', help='目标商店，决定默认输出路径与发行文件名')
parser.add_argument('--validation-file', type=Path, help='本次实际验证结果 JSON，避免沿用历史结果')
args = parser.parse_args()
build = root / ('build-firefox' if args.store == 'firefox' else 'build')
manifest = json.loads((build / 'manifest.json').read_text())
if args.store == 'firefox':
    gecko = manifest['browser_specific_settings']['gecko']
    assert gecko['id'] == 'tstab@takuron' and gecko['data_collection_permissions']
else:
    assert 'browser_specific_settings' not in manifest
version = manifest['version']
assert re.fullmatch(r'\d+(?:\.\d+){0,3}', version)
output = args.output_dir.resolve() if args.output_dir else root / 'release-materials' / version / args.store
assert manifest['name'] == '__MSG_extensionName__'
assert manifest['description'] == '__MSG_extensionDescription__'
assert manifest['action']['default_title'] == '__MSG_actionTitle__'
assert manifest['default_locale'] == 'zh_CN'
native_locales = {code: json.loads((build / '_locales' / code / 'messages.json').read_text())
                  for code in ['zh_CN', 'en']}
for messages in native_locales.values():
    assert messages['extensionName']['message'] == 'TSTab'
    assert 0 < len(messages['extensionDescription']['message']) <= 132
    assert messages['actionTitle']['message']
assert manifest['manifest_version'] == 3
assert manifest['version'] == json.loads((root / 'package.json').read_text())['version']
assert manifest['permissions'] == ['storage', 'activeTab', 'bookmarks', 'search']
assert manifest['host_permissions'] == ['https://v1.hitokoto.cn/*']
assert manifest['content_security_policy']['extension_pages'] == "script-src 'self'; object-src 'self';"
for required in [manifest['chrome_url_overrides']['newtab'], manifest['action']['default_popup'],
                 *manifest['icons'].values(), 'LICENSE', 'NOTICE.txt', 'THIRD_PARTY_LICENSES.txt',
                 'licenses/dashboard-icons-LICENSE.txt', 'licenses/unsplash-LICENSE.txt',
                 'licenses/bundled-packages.json']:
    assert (build / required).is_file(), required


class Scripts(HTMLParser):
    def handle_starttag(self, tag, attrs):
        if tag == 'script':
            source = dict(attrs).get('src', '')
            assert source.startswith('/') and not source.startswith('//'), source
            assert (build / source.lstrip('/')).is_file(), source


for page in ['newtab.html', 'popup.html']:
    Scripts().feed((build / page).read_text())

output.mkdir(parents=True, exist_ok=True)
archive_paths = [output / f'TSTab-{version}-{args.store}.zip', output / f'TSTab-{version}-source.zip']
if args.store == 'chrome':
    crx_path = output / f'TSTab-{version}-chrome.crx'
    archive_paths.append(crx_path)
for path in [*archive_paths, output / 'SHA256SUMS.txt', output / 'release-manifest.json']:
    if path.exists() or path.is_symlink():
        raise SystemExit(f'停止以避免覆盖已有发行文件：{path}')

# 以固定时间戳与固定文件顺序归档，逐文件校验 ZIP 与工作区一致。
zip_time = (2026, 10, 20, 0, 0, 0)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write_archive(path, entries):
    with zipfile.ZipFile(path, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in sorted(entries.items()):
            info = zipfile.ZipInfo(name, zip_time)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compresslevel=9)
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == set(entries)
        for name, data in entries.items():
            assert archive.read(name) == data, name


# 固定上传公钥的 SHA-256，防止误用其他签名密钥。私钥不进入任何归档。
upload_key_sha256 = 'bee7099d0b7c1adbbaf4081529b73b44b69e293001d111f697bd1237ab479afb'


def sign_chrome(entries):
    key = root / 'release-materials/crx-signing/TSTab-private.pem'
    if not key.is_file():
        raise SystemExit(f'缺少 Chrome 上传私钥，请恢复原私钥：{key}')
    public_key = subprocess.check_output(
        ['openssl', 'pkey', '-in', str(key), '-pubout', '-outform', 'DER'])
    if digest(public_key) != upload_key_sha256:
        raise SystemExit('Chrome 上传私钥与预期公钥不匹配，停止打包。')

    # 在临时目录打包已检查过的同一份文件快照，避免写入 build 或复用浏览器配置。
    with tempfile.TemporaryDirectory(prefix='tstab-crx-') as tmp:
        folder = Path(tmp) / 'extension'
        for name, data in entries.items():
            file = folder / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
        chromium = [os.environ.get('CHROMIUM_PATH', 'chromium'), '--headless',
                    '--disable-background-networking', f'--user-data-dir={tmp}/profile']
        subprocess.run([*chromium, f'--pack-extension={folder}', f'--pack-extension-key={key}'],
                       check=True, timeout=120)
        signed = folder.with_suffix('.crx')
        subprocess.run([*chromium, f'--validate-crx={signed}'], check=True, timeout=120,
                       stdout=subprocess.PIPE)
        # Chromium 会增加目录项，逐个比对所有实际文件。
        with zipfile.ZipFile(signed) as archive:
            files = [item.filename for item in archive.infolist() if not item.is_dir()]
            if sorted(files) != sorted(entries) or any(archive.read(name) != entries[name] for name in files):
                raise SystemExit('CRX 与扩展 ZIP 的文件内容不一致。')
        return signed.read_bytes()


extension = {}
for file in sorted(build.rglob('*')):
    if not file.is_file():
        continue
    assert not file.is_symlink(), file
    name = file.relative_to(build).as_posix()
    # _locales 是浏览器原生本地化的保留特例，必须随扩展一同归档。
    assert not any(part.startswith('.') or (part.startswith('_') and not (index == 0 and part == '_locales'))
                   for index, part in enumerate(Path(name).parts)), name
    extension[name] = file.read_bytes()
assert 'manifest.json' in extension
assert not any(name.startswith(('build/', 'src/', 'docs/', 'release-materials/', 'node_modules/')) for name in extension)

# 只读取公开项目所需目录及根文件，不读取本机凭据或忽略的发行材料。
directories = {'src', 'static', 'scripts', 'tests', 'docs'}
root_files = {'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vite.config.js', 'svelte.config.js', 'tsconfig.json',
              'README.md', 'LICENSE', '.gitignore', 'llm_readme.md', 'llm_log.py', 'llm_log.txt'}
paths = subprocess.check_output(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], cwd=root).decode().split('\0')
source = {}
for relative in sorted(set(paths)):
    file = root / relative
    if not relative or not file.is_file():
        continue
    parts = Path(relative).parts
    if parts[0] not in directories and relative not in root_files:
        continue
    assert not file.is_symlink(), relative
    source[relative] = file.read_bytes()
for required in ['scripts/bundled-licenses.mjs', 'static/NOTICE.txt', 'pnpm-lock.yaml', 'docs/privacy.html']:
    assert required in source, required

record = {
    'name': native_locales[manifest['default_locale']]['extensionName']['message'], 'version': version,
    'locales': sorted(native_locales),
    'createdAt': datetime.now(timezone.utc).isoformat(),
    'gitBaseCommit': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root).decode().strip(),
    'sourceIncludesWorkingTreeChanges': bool(subprocess.check_output(['git', 'status', '--porcelain'], cwd=root)),
    'privacyPolicy': 'https://takuron.com/TSTab/privacy.html',
    'targetStore': args.store,
    'validation': json.loads(args.validation_file.read_text()) if args.validation_file else {'status': 'not recorded for this package'},
    'extensionFiles': {name: digest(data) for name, data in sorted(extension.items())},
    'sourceFiles': {name: digest(data) for name, data in sorted(source.items())},
    'bundledPackages': json.loads(extension['licenses/bundled-packages.json'])
}
if args.store == 'chrome':
    signed_crx = sign_chrome(extension)
    record['uploadPublicKeySha256'] = upload_key_sha256
source['SOURCE_SNAPSHOT.json'] = (json.dumps(record, ensure_ascii=False, indent=2) + '\n').encode()
write_archive(archive_paths[0], extension)
write_archive(archive_paths[1], {f'TSTab-{version}-source/{name}': data for name, data in source.items()})
if args.store == 'chrome':
    with crx_path.open('xb') as file:
        file.write(signed_crx)
record['archives'] = {path.name: {'sha256': digest(path.read_bytes()), 'bytes': path.stat().st_size} for path in archive_paths}
(output / 'release-manifest.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n')
(output / 'SHA256SUMS.txt').write_text(''.join(f"{data['sha256']}  {name}\n" for name, data in record['archives'].items()))
print(json.dumps({'archives': record['archives'], 'extensionFileCount': len(extension),
                  'sourceFileCount': len(source)}, ensure_ascii=False, indent=2))
