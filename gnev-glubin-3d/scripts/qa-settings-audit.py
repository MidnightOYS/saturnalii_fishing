"""Run after npm run build:visual-v2. Requires Python Playwright and a Chromium install.
PW_CHROMIUM_PATH=/path/to/chromium python scripts/qa-settings-audit.py
Only the local build is served; the error scenario intentionally fails one phase-art request.
"""
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

root = Path(__file__).resolve().parents[1] / 'dist' / 'visual-v2'
assert (root / 'visual-v2.html').is_file(), 'Build Visual V2 first'
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=root))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/visual-v2.html'

def reveal(locator):
    # Open the native disclosures from outside in; never change game state via script.
    chain = locator.locator('xpath=ancestor::details')
    for i in range(chain.count()):
        detail = chain.nth(i)
        if not detail.evaluate('(e) => e.open'):
            detail.locator(':scope > summary').click()

def field(page, id):
    r = page.locator('#' + id)
    return r.locator('xpath=preceding-sibling::*[1]').locator('.ss-exact')

def run(browser, mobile):
    w, h = (390, 844) if mobile else (1440, 900)
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=.6, reduced_motion='reduce')
    p = ctx.new_page(); p.set_default_timeout(60000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    # Hold the clock disabled during an actual missing-map failure on the first attempt.
    if not mobile:
        p.route('**/day-cycle/evening/tiles/0-0.webp', lambda route: route.abort())
    p.goto(url, wait_until='domcontentloaded'); p.locator('#settings-toggle').wait_for()
    p.keyboard.press('o'); expect(p.locator('#s-tab-view')).to_be_focused()
    p.keyboard.press('ArrowRight'); expect(p.locator('#s-tab-presets')).to_be_focused()
    p.keyboard.press('ArrowRight'); expect(p.locator('#s-tab-water')).to_be_focused()
    p.locator('#s-tab-day-cycle').click()
    duration = p.locator('#day-cycle-day'); exact = field(p,'day-cycle-day')
    if not mobile:
        expect(p.locator('#day-cycle-retry')).to_be_visible(timeout=90000)
        expect(duration).to_be_disabled(); expect(exact).to_be_disabled()
        p.unroute('**/day-cycle/evening/tiles/0-0.webp'); p.locator('#day-cycle-retry').click()
    expect(duration).to_be_enabled(timeout=90000); expect(exact).to_be_enabled()
    exact.fill('160'); exact.press('Enter'); expect(duration).to_have_value('160')
    exact.fill('172'); exact.press('Escape'); expect(exact).to_have_value('160'); expect(duration).to_have_value('160')
    p.locator('[data-time-phase=night]').click(); expect(p.locator('#day-cycle-phase')).to_have_text('Ночь'); expect(p.locator('#day-cycle-playback')).to_have_text('Продолжить')
    p.locator('#s-tab-cloud').click(); cloud=p.locator('#cloud-crownVariation'); reveal(cloud)
    expect(cloud).to_be_checked(); seed=p.locator('#cloud-crownSeed'); seed_exact=field(p,'cloud-crownSeed'); expect(seed).to_be_disabled(); expect(seed_exact).to_be_disabled()
    cloud.uncheck(); expect(seed_exact).to_be_enabled(); seed_exact.fill('855'); seed_exact.press('Enter'); expect(seed).to_have_value('855')
    full=field(p,'cloud-crownFullZoom'); high=field(p,'cloud-crownHideZoom'); full.fill('155'); full.press('Enter'); expect(p.locator('#cloud-crownHideZoom')).to_have_attribute('min','156'); expect(high).to_have_value('156')
    high.fill('100'); high.press('Enter'); expect(high).to_have_value('156'); expect(high).to_have_attribute('title','Точное значение: 156–390%')
    p.locator('#s-tab-fauna').click(); mix=p.locator('select[id$="-global-mix"]'); reveal(mix); mix.select_option('overlap'); sep=p.locator('input[id$="-global-separation"]'); sep_exact=field(p,sep.get_attribute('id')); expect(sep_exact).to_be_disabled(); mix.select_option('spread'); expect(sep_exact).to_be_enabled()
    p.locator('#s-tab-view').click(); good=field(p,'map-zoom'); good.fill('225'); good.press('Enter'); expect(p.locator('#map-zoom')).to_have_value('225'); p.locator('#reset-view').click(); expect(good).to_have_value('100')
    # Untouched exact field must track a change from camera wheel, not revert it on blur.
    good.focus(); p.mouse.move(110,120); p.mouse.wheel(0,-130); expect(p.locator('#map-zoom')).not_to_have_value('100'); p.locator('#s-tab-boat').click(); expect(p.locator('#map-zoom')).not_to_have_value('100')
    p.keyboard.press('Escape'); expect(p.locator('#settings')).to_be_hidden(); expect(p.locator('#settings-toggle')).to_be_focused()
    assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Horizontal overflow'
    assert not errors, errors
    print(f'PASS {w}×{h}: keyboard navigation, phase controls, exact input, cloud seed/threshold, fauna distribution, zoom/reset, zero page errors', flush=True)
    ctx.close()

try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('PW_CHROMIUM_PATH'), args=['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage'])
        run(browser, False); run(browser, True); browser.close()
finally:
    server.shutdown(); server.server_close()
