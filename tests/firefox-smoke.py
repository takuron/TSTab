"""用独立临时配置和 Firefox 自带的 Marionette 验证最终扩展，使用 Python 标准库。"""
import itertools
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time


class Marionette:
    def __init__(self, connection):
        self.connection = connection
        self.stream = connection.makefile('rb')
        self.ids = itertools.count(1)
        assert self.receive()['marionetteProtocol'] == 3

    def receive(self):
        # Marionette 消息由十进制字节数、冒号和 JSON 正文组成。
        size = b''
        while (char := self.stream.read(1)) != b':':
            if not char:
                raise EOFError('Firefox 调试连接关闭')
            size += char
        return json.loads(self.stream.read(int(size)))

    def call(self, method, **arguments):
        request_id = next(self.ids)
        packet = json.dumps([0, request_id, method, arguments]).encode()
        self.connection.sendall(str(len(packet)).encode() + b':' + packet)
        kind, reply_id, error, result = self.receive()
        assert kind == 1 and request_id == reply_id
        if error:
            raise RuntimeError(error)
        return result

    def js(self, script, *args):
        return self.call('WebDriver:ExecuteScript', script=script, args=args, sandbox=None)['value']

    def wait(self, expression):
        for _ in range(150):
            if self.js('return ' + expression):
                return
            time.sleep(0.05)
        raise TimeoutError(expression)

    def new_tab(self):
        # 通过浏览器的新标签页命令验证实际接管，避免直接加载扩展 URL 掩盖清单错误。
        previous = set(self.call('WebDriver:GetWindowHandles'))
        self.call('Marionette:SetContext', value='chrome')
        self.wait("window.BROWSER_NEW_TAB_URL?.startsWith('moz-extension://')")
        self.js('window.BrowserCommands.openTab()')
        self.call('Marionette:SetContext', value='content')
        for _ in range(100):
            opened = set(self.call('WebDriver:GetWindowHandles')) - previous
            if opened:
                break
            time.sleep(0.05)
        handle, = opened
        self.call('WebDriver:SwitchToWindow', handle=handle)
        self.wait("location.pathname === '/newtab.html' && document.querySelector('[data-search] select:enabled')")
        return handle


def verify(client):
    build = Path('build-firefox').resolve()
    manifest = json.loads((build / 'manifest.json').read_text())
    gecko = manifest.pop('browser_specific_settings')['gecko']
    assert manifest == json.loads(Path('build/manifest.json').read_text())
    assert gecko['data_collection_permissions']['required'] == ['none']
    assert client.call('Addon:Install', path=str(build), temporary=True)['value'] == gecko['id']
    first = client.new_tab()
    js, wait = client.js, client.wait
    assert js('return typeof browser.search.query') == 'function'
    assert js("return document.querySelector('[data-search] select').value") == 'default'
    assert js('return browser.storage.local.get("searchEngine")') == {'searchEngine': 'default'}
    wait("document.querySelector('img')?.naturalWidth >= 1920")
    assert js('return browser.permissions.contains(arguments[0])',
              {'data_collection': gecko['data_collection_permissions']['optional']}) is False

    # 同时覆盖两条同址书签和一条命中预置图标的书签。
    folder = js("return browser.bookmarks.create({title:'TSTab test'})")
    js("""return Promise.all(['First', 'Second'].map(title => browser.bookmarks.create({
        parentId: arguments[0], title, url: 'https://tstab.invalid/'
    })))""", folder['id'])
    js("return browser.bookmarks.create({parentId: arguments[0], title:'GitHub', url:'https://github.com/'})", folder['id'])

    def check_icons():
        wait("""document.querySelectorAll('nav a[href="https://tstab.invalid/"]').length === 2""")
        # 等待实际解码，避免仅凭 img 节点误判图标加载成功。
        wait("""document.querySelector('nav a[href="https://github.com/"] img')?.naturalWidth > 0""")
        assert js("""return document.querySelector('nav a[href="https://github.com/"] img').currentSrc
            === browser.runtime.getURL('icons/qa/github.svg')""")
        assert not js("""return document.querySelector('nav a[href="https://tstab.invalid/"] img')""")
        assert not js("return performance.getEntriesByType('resource').some(r => r.name.startsWith('https://tstab.invalid/'))")

    js("document.querySelector('[data-settings]').click()")
    wait("document.querySelector('dialog[open] input[value=bookmark]')")
    js("document.querySelector('input[value=bookmark]').click()")
    wait(f"""document.querySelector('option[value="{folder['id']}"]') !== null""")
    js("""const select = document.querySelector('option[value="toolbar_____"]').parentElement;
        select.value = arguments[0];
        select.dispatchEvent(new Event('change', {bubbles:true}))""", folder['id'])
    check_icons()
    # 界面会先乐观更新，独立等待持久化事务完成。
    wait(f"browser.storage.local.get('bookmarkFolderId').then(v => v.bookmarkFolderId === {json.dumps(folder['id'])})")
    assert not js("return document.querySelector('dialog [role=alert]')")

    client.new_tab()
    check_icons()
    js("return browser.storage.local.set({locale:'en-US',quickAccessPosition:'top'})")
    client.call('WebDriver:SwitchToWindow', handle=first)
    wait("document.querySelector('#qa-position').value === 'top'")
    wait("document.documentElement.lang === 'en-US'")
    # 模拟导入在此配置不存在的 Chromium 文件夹，提示用户重新选择。
    js("return browser.storage.local.set({bookmarkFolderId:'1'})")
    wait("""document.querySelector('option[value="1"]:disabled')?.selected""")
    # 用内部页验证弹窗走正常的不支持地址分支，不能触发添加操作。
    js("setTimeout(() => { location.href = browser.runtime.getURL('popup.html'); }, 0)")
    wait("document.querySelector('[data-popup] footer button:disabled') && document.documentElement.lang === 'en-US'")
    unsupported = json.loads(Path('src/lib/i18n/locales/en-US.json').read_text())['popup']['unsupportedUrl']
    wait(f"document.body.innerText.includes({json.dumps(unsupported)})")
    assert js('return browser.tabs.query({active:true,currentWindow:true}).then(t=>t.length)') == 1
    # 通过不可用的本机代理阻止访问搜索服务，只检查浏览器发起的目标导航。
    client.new_tab()
    js("""const form = document.querySelector('[data-search]');
        form.querySelector('input').value = 'tstabtestquery';
        form.requestSubmit()""")
    client.call('Marionette:SetContext', value='chrome')
    wait("window.gBrowser.selectedBrowser.currentURI.spec.includes('tstabtestquery')")
    client.call('Marionette:SetContext', value='content')
    print('PASS: Firefox 新标签页、壁纸、默认搜索跳转、书签 GUID、图标权限、跨页同步和弹窗')


def run(profile):
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        port = probe.getsockname()[1]
    # 拦截临时配置的外部 HTTP 请求，避免测试依赖联网。
    prefs = {'marionette.port': port, 'browser.shell.checkDefaultBrowser': False,
             'app.shield.optoutstudies.enabled': False, 'app.normandy.enabled': False,
             'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': 1,
             'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': 1}
    (profile / 'user.js').write_text(''.join(f'user_pref("{k}", {json.dumps(v)});\n' for k, v in prefs.items()))
    process = subprocess.Popen([
        os.environ.get('FIREFOX_PATH', 'firefox'), '-headless', '-no-remote', '-profile', str(profile),
        '--marionette', '--remote-allow-system-access', 'about:blank'
    ], env={**os.environ, 'MOZ_REMOTE_ALLOW_SYSTEM_ACCESS': '1'})
    try:
        for _ in range(150):
            if process.poll() is not None:
                raise RuntimeError('Firefox 启动失败')
            try:
                connection = socket.create_connection(('127.0.0.1', port), timeout=15)
                break
            except ConnectionRefusedError:
                time.sleep(0.1)
        else:
            raise TimeoutError('Firefox 调试端口未就绪')
        with connection:
            client = Marionette(connection)
            session = client.call('WebDriver:NewSession')
            assert Path(session['capabilities']['moz:profile']).resolve() == profile.resolve()
            verify(client)
            client.call('Marionette:Quit', flags=['eForceQuit'])
            process.wait(timeout=10)
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='tstab-firefox-') as directory:
        run(Path(directory))
