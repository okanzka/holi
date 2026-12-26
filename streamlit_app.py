"""Heybe on Streamlit: a thin wrapper that shows the static site inside one component.

The pages, CSS and JS are bundled into a small in-browser "router" (a nested iframe whose
srcdoc is swapped on navigation). There is no server.js here: flights still show every airline
(Ryanair and Kiwi.com answer the browser), but hotel prices and the Google Flights check need the server
(same as opening index.html as a file). Run locally: streamlit run streamlit_app.py
"""
import base64
import json
import random
import re
from pathlib import Path

import streamlit as st

ROOT = Path(__file__).parent
PAGES = ["index.html", "bus.html", "train.html", "hotels.html", "things.html", "ideas.html", "calendar.html", "daysoff.html", "help.html"]
NAV_RE = re.compile(r"""location\.href\s*=\s*(['"])([a-z]+\.html[^'"]*)\1""")

# runs first inside every page: route clicks on local *.html links through the shell
ROUTER = """<script>
try{if(parent.__hash)location.hash=parent.__hash;window.__qs=parent.__qs||"";}catch(e){}
document.addEventListener('click',e=>{const a=e.target.closest('a[href]');if(!a)return;
const h=a.getAttribute('href');if(/^[a-z]+\\.html/.test(h)){e.preventDefault();parent.__go(h);}},true);
</script>"""


def version() -> float:
    """newest change to the site's files: a new push of only CSS or JS still rebuilds the cached bundle"""
    files = [*ROOT.glob("*.html"), *(ROOT / "js").glob("*.js"), ROOT / "css" / "style.css", *(ROOT / "background-image").glob("*")]
    return max(p.stat().st_mtime for p in files if p.is_file())


PHOTOS = sorted(int(p.stem.split("-")[1]) for p in (ROOT / "background-image").glob("hero-*.webp"))


@st.cache_data(max_entries=len(PHOTOS))
def bundle(version: float, photo: int) -> str:
    def esc(s: str) -> str:  # safe inside a <script> block as a JSON literal
        return s.replace("</", "<\\/")

    assets = {}
    for f in (ROOT / "js").glob("*.js"):
        js = NAV_RE.sub(lambda m: f"parent.__go('{m.group(2)}')", f.read_text("utf-8"))
        # srcdoc pages have no query string of their own: links like bus.html?from=… pass it through window.__qs
        assets[f.name] = js.replace("location.search", "(window.__qs||location.search)")
    css = (ROOT / "css" / "style.css").read_text("utf-8")
    # the pages are served from srcdoc, so a relative image path in the CSS has nowhere to load from:
    # inline the header photo of this visit as a data URI and leave the others out (js/hero.js reads window.__photo)
    def inline_image(m: re.Match) -> str:
        path = ROOT / "background-image" / m.group(1)
        if path.stem.startswith("hero-") and path.stem != f"hero-{photo}":
            return "none"
        if not path.is_file():
            return m.group(0)
        mime = {".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}.get(path.suffix.lower(), "application/octet-stream")
        return f'url("data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}")'
    css = re.sub(r'url\("\.\./background-image/([^"]+)"\)', inline_image, css)

    pages = {}
    for name in PAGES:
        html = (ROOT / name).read_text("utf-8")
        html = html.replace('<link rel="stylesheet" href="css/style.css">', "<!--CSS-->")
        html = re.sub(r'<script src="js/([\w.]+)"></script>', r"<!--JS:\1-->", html)
        html = html.replace("<head>", "<head>" + ROUTER, 1)
        pages[name] = html

    return f"""<!doctype html><html><head><meta charset="utf-8">
<style>html,body{{margin:0;height:100%}}iframe{{border:0;width:100%;height:100%;display:block}}</style>
</head><body><iframe id="f"></iframe><script>
const P={esc(json.dumps(pages))}, A={esc(json.dumps(assets))}, CSS={esc(json.dumps(css))};
window.__photo={photo};
const S='<'+'/script>';
function build(n){{return P[n].replace('<!--CSS-->','<style>'+CSS+'</'+'style>')
  .replace(/<!--JS:([\\w.]+)-->/g,(m,k)=>'<script>'+A[k]+S);}}
window.__go=u=>{{const [p,h]=u.split('#'), [n,q]=p.split('?'); if(P[n]){{window.__hash=h?'#'+h:''; window.__qs=q?'?'+q:''; document.getElementById('f').srcdoc=build(n);}}}};
__go('index.html');
</script></body></html>"""


st.set_page_config(page_title="Heybe", page_icon=str(ROOT / "icons" / "icon-192.png"), layout="wide")
st.markdown(
    "<style>.block-container{padding:0.25rem 0.25rem 0;max-width:100%}"
    "header[data-testid='stHeader'],footer{display:none}"
    # the site fills the screen (phones too): one scroll, inside the site, and nothing cut off below
    ".stElementContainer:has(.stIFrame){height:auto!important;flex:0 0 auto!important}"
    "[data-testid='stVerticalBlock']{gap:0.25rem}"
    ".stIFrame{height:calc(100dvh - 2.4rem)!important}"
    "[data-testid='stCaptionContainer']{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style>",
    unsafe_allow_html=True,
)
st.caption("🧪 Online: uçuşlar canlı, tüm havayolları (Ryanair + Kiwi.com)")
photo = st.session_state.setdefault("photo", random.choice(PHOTOS))  # one per visit
st.iframe(bundle(version(), photo), height=1100)
