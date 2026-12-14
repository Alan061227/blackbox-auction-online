# -*- coding: utf-8 -*-
"""把 game/ 整个游戏打包成单文件自包含 HTML（代码+图片全内联）"""
import os, io, base64, json, sys
from PIL import Image

# Windows 控制台可能是 GBK/CP950，统一输出编码，避免中文 print 直接崩
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding='utf-8')
    except Exception:
        pass

ROOT = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.join(ROOT, 'game')
ITEM_DIR = os.path.join(GAME, 'assets', 'items')
BG_DIR = os.path.join(GAME, 'assets', 'bg')

def to_uri(path, max_size, quality):
    im = Image.open(path).convert('RGB')
    im.thumbnail((max_size, max_size), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format='JPEG', quality=quality, optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')

print('压缩并编码图片...')
img_data = {}
item_files = sorted(f for f in os.listdir(ITEM_DIR) if f.endswith('.jpg'))
for f in item_files:
    img_data[f[:-4]] = to_uri(os.path.join(ITEM_DIR, f), 200, 70)
bg_files = sorted(f for f in os.listdir(BG_DIR) if f.endswith('.jpg'))
for f in bg_files:
    img_data[f[:-4]] = to_uri(os.path.join(BG_DIR, f), 1000, 68)
print(f'  物品图 {len(item_files)} 张, 背景图 {len(bg_files)} 张')

# 注入的全局资源表
inject = 'const IMG_DATA = ' + json.dumps(img_data, ensure_ascii=False, separators=(',', ':')) + ';\n'
inject += ("const BG_MAP = {port:IMG_DATA.bg_warehouse,dock:IMG_DATA.bg_warehouse,"
           "bonded:IMG_DATA.bg_warehouse,military:IMG_DATA.bg_crates,"
           "antique:IMG_DATA.bg_auction,secret:IMG_DATA.bg_container,container:IMG_DATA.bg_container};\n")

# 处理 data.js
data_js = open(os.path.join(GAME, 'js', 'data.js'), encoding='utf-8').read()
data_js = data_js.replace('img: `assets/items/${a[0]}.jpg`,', 'img: IMG_DATA[a[0]],')
assert 'assets/items' not in data_js, 'data.js 仍有残留路径'

# 构建前体检：每个藏品都必须有对应图片，否则单文件里会是一张裂图
import re
_items_block = re.search(r'const ITEMS = \[(.*?)\n\];', data_js, re.S)
assert _items_block, '找不到 ITEMS 数组'
item_ids = re.findall(r"\['([a-z0-9_]+)',", _items_block.group(1))
missing = [i for i in item_ids if i not in img_data]
assert not missing, '缺少藏品图片: ' + ', '.join(missing)
for bg in ('bg_warehouse', 'bg_crates', 'bg_auction', 'bg_container'):
    assert bg in img_data, '缺少背景图: ' + bg
print(f'  藏品 {len(item_ids)} 件，图片全部命中')

# 处理 ai.js
ai_js = open(os.path.join(GAME, 'js', 'ai.js'), encoding='utf-8').read()

# 处理 audio.js
audio_js = open(os.path.join(GAME, 'js', 'audio.js'), encoding='utf-8').read()

# 处理 app.js
app_js = open(os.path.join(GAME, 'js', 'app.js'), encoding='utf-8').read()
old_venue = "background-image:url('assets/bg/${v.id === 'antique' ? 'bg_auction' : v.id === 'secret' ? 'bg_container' : v.id === 'military' ? 'bg_crates' : 'bg_warehouse'}.jpg')"
assert old_venue in app_js, 'venue 路径未找到'
app_js = app_js.replace(old_venue, "background-image:url(${BG_MAP[v.id]})")
old_cont = "url('assets/bg/bg_container.jpg')"
assert old_cont in app_js, 'container 路径未找到'
app_js = app_js.replace(old_cont, "url(${IMG_DATA.bg_container})")
assert 'assets/' not in app_js, 'app.js 仍有残留路径'

# 处理 CSS
css = open(os.path.join(GAME, 'css', 'style.css'), encoding='utf-8').read()
css = css.replace("url('../assets/bg/bg_container.jpg')", f"url({img_data['bg_container']})")
css = css.replace("url('assets/bg/bg_container.jpg')", f"url({img_data['bg_container']})")
assert 'assets/' not in css, 'CSS 仍有残留路径'

# @import Google Fonts 保留（联网时更好看，离线自动降级）
html = open(os.path.join(GAME, 'index.html'), encoding='utf-8').read()
html = html.replace('<link rel="stylesheet" href="css/style.css">', f'<style>\n{css}\n</style>')
html = html.replace('<script src="js/data.js"></script>', f'<script>\n{inject}\n{data_js}\n</script>')
html = html.replace('<script src="js/ai.js"></script>', f'<script>\n{ai_js}\n</script>')
html = html.replace('<script src="js/audio.js"></script>', f'<script>\n{audio_js}\n</script>')
html = html.replace('<script src="js/app.js"></script>', f'<script>\n{app_js}\n</script>')
assert '<script src=' not in html and 'stylesheet' not in html, 'HTML 仍有外部引用'

out = os.path.join(ROOT, '黑箱竞拍_完整版.html')
with open(out, 'w', encoding='utf-8') as f:
    f.write(html)
size = os.path.getsize(out)
print(f'已生成: {out}')
print(f'大小: {size/1024/1024:.2f} MB ({size:,} 字节)')
