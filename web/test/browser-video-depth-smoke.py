"""Exercise the Vite-served video depth pipeline in a real Chromium browser.

python test/browser-video-depth-smoke.py http://127.0.0.1:3000 moving-input.mp4 result.mp4 --browser /path/to/chrome
"""
import argparse
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("origin")
parser.add_argument("input", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--browser")
parser.add_argument("--dist", type=Path, help="Serve the production build on a temporary loopback port")
parser.add_argument("--check-cancel", action="store_true")
parser.add_argument("--gpu", action="store_true")
args = parser.parse_args()
module = "/src/services/browser-video-depth.ts"
navigate_to = "/@vite/client"
if args.dist:
    asset, = args.dist.glob("assets/browser-video-depth-*.js")
    module = "/assets/" + asset.name
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=args.dist))
    Thread(target=server.serve_forever, daemon=True).start()
    args.origin = f"http://127.0.0.1:{server.server_port}"
    navigate_to = "/index.html"
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=args.browser, args=[] if args.gpu else ["--disable-gpu"])
    page = browser.new_page()
    # Keep Vite hot reload from replacing the test page while other worktrees rebuild.
    page.route_web_socket("**/*", lambda _socket: None)
    page.on("console", lambda message: print(message.type, message.text[:260], flush=True) if message.type == "error" or message.text.startswith("Depth ") else None)
    page.on("pageerror", lambda err: print("Browser error", err, flush=True))
    page.goto(args.origin.rstrip("/") + navigate_to, wait_until="domcontentloaded")
    result = page.evaluate("""async ({input,module,checkCancel}) => {
        const {captureNodeDepth} = await import(module);
        const bytes = Uint8Array.from(atob(input), c => c.charCodeAt(0));
        const source = new Blob([bytes], {type: 'video/mp4'});
        const node = {id:'input', metadata:{content:URL.createObjectURL(source)}};
        if (checkCancel) {
            const cancel = new AbortController();
            let aborted = false;
            try {
                await captureNodeDepth(node, (p) => {if (p.phase==='frames' && p.done===1) cancel.abort();}, cancel.signal);
            } catch (error) {
                if (!cancel.signal.aborted) throw error;
                aborted = true;
            }
            if (!aborted) throw Error('Active job was not cancelled');
            console.log('Depth cancellation passed');
        }
        const blob = await captureNodeDepth(node, (p) => console.log('Depth ' + JSON.stringify(p)), new AbortController().signal);
        const video = document.createElement('video');
        video.muted = true;
        const meta = new Promise((resolve,reject) => {video.onloadedmetadata=resolve; video.onerror=()=>reject(video.error);});
        video.src = URL.createObjectURL(blob);
        await meta;
        await video.play();
        await new Promise((resolve,reject) => {video.onended=resolve; video.onerror=()=>reject(video.error);});
        const url = await new Promise((resolve,reject) => {const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});
        return {width: video.videoWidth, height: video.videoHeight, duration: video.duration, mime:blob.type, payload:url.split(',')[1]};
    }""", {"input": base64.b64encode(args.input.read_bytes()).decode("ascii"), "module":module, "checkCancel":args.check_cancel})
    args.output.write_bytes(base64.b64decode(result.pop("payload")))
    print(result, args.output.stat().st_size)
