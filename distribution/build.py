"""Build the static, offline and Windows editions from the project's current catalog."""
from pathlib import Path
from base64 import b64encode
from hashlib import sha256
import json
import re
import shutil
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from engine import KB, DOCS, SERVICES, SUGGEST, INDEX, ALIASES
from playwright.sync_api import sync_playwright

SRC = ROOT / "public"
DIST = ROOT / "distribution"
OUT = ROOT / "发布版"
OUT.mkdir(exist_ok=True)
def read(path):
    return path.read_text(encoding="utf-8")
def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
def script(s, kind=""):
    return "<script"+kind+">"+re.sub("</script",r"<\\/script",s,flags=re.I)+"</script>"

def export_icons():
    # Export the existing book mark from the application at the manifest sizes.
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome",headless=True)
        page = browser.new_page()
        page.set_content('<style>'+read(SRC/'style.css')+'</style><div class="brandmark"><i data-lucide="book-open"></i><b>✦</b></div>')
        page.add_script_tag(path=str(SRC/'assets/icons.js'))
        page.evaluate("lucide.createIcons()")
        for size in (192,512):
            page.set_viewport_size({"width":size,"height":size})
            page.evaluate("""n=>{const e=document.querySelector('.brandmark');document.body.style.background='#dcf0c6';e.style.transformOrigin='top left';e.style.transform='scale('+n/45+')'}""",size)
            page.screenshot(path=str(OUT/f"icon-{size}.png"))
        browser.close()

catalog={**KB,"entries":DOCS,"services":SERVICES,"suggested":SUGGEST}
vectors={t:[round(INDEX.idf[t],7),*INDEX.axes[:,n].round(7).tolist()] for t,n in INDEX.vocab.items()}
dense={d["id"]:row.round(7).tolist() for d,row in zip(DOCS,INDEX.dense)}
data=dump(dict(catalog=catalog,aliases=ALIASES,vectors=vectors,dense=dense)).replace("<",r"\u003c")
css=read(SRC/'style.css')
install_css='\n#install-app{background:#eaf2e6;color:#164d3b;border-radius:6px;padding:5px 9px;font-weight:600}#install-app[hidden]{display:none}'
web_css=css.replace("url('/assets/","url('./assets/")+install_css
for name,mime in [('campus.jpg','image/jpeg'),('lake.png','image/png')]:
    css=css.replace('/assets/'+name,'data:'+mime+';base64,'+b64encode((SRC/'assets'/name).read_bytes()).decode())
css+=install_css
html=read(SRC/'index.html')
html=html.replace('<link rel="stylesheet" href="/style.css">','<style>'+css+'</style>')
html=html.replace('<script src="/assets/icons.js" defer></script><script src="/app.js" type="module"></script>','')
html=html.replace('<span id="today">','<button id="install-app" type="button">下载安装</button><span id="today">')
appjs=read(SRC/'app.js').replace('回答依据学校公开资料','独立开发 · 回答依据学校公开资料')
scripts=[script(read(SRC/'assets/icons.js')), '<script type="application/json" id="campus-data">'+data+'</script>',
         script(read(DIST/'offline.js')),script(read(DIST/'install.js')),script(appjs,' type="module"')]
notices = read(ROOT/'LICENSE')+'\nLucide license:\n'+read(SRC/'assets/lucide-LICENSE')
html=html.replace('</body>','\n'.join(scripts)+'\n<!--\n'+notices.replace('--','—')+'\n-->\n</body>')
(OUT/'index.html').write_text(html,encoding='utf-8')
export_icons()
manifest={"id":"./","name":"校务通 · 校园事务助手","short_name":"校务通","lang":"zh-CN","start_url":"./index.html","scope":"./",
          "display":"standalone","background_color":"#f6f8f5","theme_color":"#133e37",
          "icons":[{"src":f"./icon-{n}.png","sizes":f"{n}x{n}","type":"image/png"} for n in (192,512)]}
(OUT/'manifest.webmanifest').write_text(dump(manifest),encoding='utf-8')
assets=['index.html','manifest.webmanifest','icon-192.png','icon-512.png']
digest=sha256(b''.join((OUT/a).read_bytes() for a in assets)).hexdigest()[:12]
worker=read(DIST/'worker.js').replace('__REVISION__',digest).replace('__ASSETS__',dump(assets))
(OUT/'sw.js').write_text(worker,encoding='utf-8')
subprocess.run([shutil.which('makensis'),'/INPUTCHARSET','UTF8','/V2','installer.nsi'],cwd=DIST,check=True)

# Serve a lightweight entry page while keeping the self-contained local file.
web = OUT/'网站'
(web/'assets').mkdir(parents=True,exist_ok=True)
web_html = html.replace('<style>'+css+'</style>','<style>'+web_css+'</style>')
web_html = web_html.replace(script(read(SRC/'assets/icons.js')), '')
web_html = web_html.replace('</body>', '<script async src="./assets/icons.js" onload="lucide.createIcons()"></script>\n</body>')
web_html = web_html.replace('href="./index.html" download="校务通.html"', 'href="./CampusQA.html" download="校务通.html"')
(web/'index.html').write_text(web_html,encoding='utf-8')
shutil.copy2(OUT/'index.html',web/'CampusQA.html')
for name in ('manifest.webmanifest','icon-192.png','icon-512.png','CampusQA-Setup.exe'):
    shutil.copy2(OUT/name,web/name)
for name in ('campus.jpg','lake.png','icons.js'):
    shutil.copy2(SRC/'assets'/name,web/'assets'/name)
web_assets=assets+['assets/icons.js','assets/campus.jpg','assets/lake.png']
revision=sha256(b''.join((web/name).read_bytes() for name in web_assets)).hexdigest()[:12]
web_worker=read(DIST/'worker.js').replace('__REVISION__',revision).replace('__ASSETS__',dump(web_assets))
(web/'sw.js').write_text(web_worker,encoding='utf-8')
with zipfile.ZipFile(ROOT/'校务通-网站发布包.zip','w',zipfile.ZIP_DEFLATED) as archive:
    for name in web_assets+['sw.js','CampusQA.html','CampusQA-Setup.exe']:
        archive.write(web/name,name)
print(OUT)

