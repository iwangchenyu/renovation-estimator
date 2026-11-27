import os, re, json, subprocess, sys

ROOT = r"/Users/wangshifu/Desktop/小程序/miniprogram"

def walk(d):
    for dp, dn, fn in os.walk(d):
        for f in fn:
            yield os.path.join(dp, f)

errors = []

# 1. JS syntax check
js_files = [f for f in walk(ROOT) if f.endswith('.js')]
for f in js_files:
    r = subprocess.run(["node", "--check", f], capture_output=True, text=True)
    if r.returncode != 0:
        errors.append(f"JS {f}: {r.stderr.strip()[:300]}")

# 2. JSON validity
json_files = [f for f in walk(ROOT) if f.endswith('.json') and 'node_modules' not in f]
for f in json_files:
    try:
        json.load(open(f, encoding='utf-8'))
    except Exception as e:
        errors.append(f"JSON {f}: {e}")

# 3. WXML tag pairing (self-closing aware)
self_closing = {'input','image','icon','progress','checkbox','radio','slider','switch',
                'rich-text','textarea','video','audio','camera','live-player','live-pusher',
                'open-data','official-account','web-view','ad','ad-custom','map','canvas',
                'cover-image','cover-view','movable-area','movable-view','scroll-view','navigator',
                'functional-page-navigator','voip-room','import','include','template','block','wxs'}
wxml_files = [f for f in walk(ROOT) if f.endswith('.wxml')]
for f in wxml_files:
    s = open(f, encoding='utf-8').read()
    # strip comments
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    stack = []
    for m in re.finditer(r'<(/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|\'[^\']*\'|[^>"\'])*?)(/?)>', s):
        close, tag, attrs, selfclose = m.group(1), m.group(2), m.group(3), m.group(4)
        if selfclose == '/':
            continue
        if close == '/':
            if not stack:
                errors.append(f"WXML {f}: closing </{tag}> with empty stack (line ~{s[:m.start()].count(chr(10))+1})")
            elif stack[-1] != tag:
                errors.append(f"WXML {f}: closing </{tag}> but top is <{stack[-1]}> (line ~{s[:m.start()].count(chr(10))+1})")
                stack.pop()
            else:
                stack.pop()
        else:
            stack.append(tag)
    if stack:
        errors.append(f"WXML {f}: unclosed tags {stack}")

print("JS files:", len(js_files), "| WXML files:", len(wxml_files), "| JSON files:", len(json_files))
if errors:
    print("FAILED:", len(errors))
    for e in errors[:40]:
        print(" -", e)
    sys.exit(1)
print("ALL PASS 0 errors")
