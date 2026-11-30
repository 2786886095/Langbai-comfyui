#!/usr/bin/env python3
"""
Langbai ComfyUI Workbench — Google Colab Sidecar Telemetry & Control Bridge.
Zero third-party dependencies (pure Python stdlib).

Exposes:
  GET  /telemetry  -> GPU/VRAM/RAM/Disk, uptime, live model download queue
  POST /download   -> Stream-download HuggingFace/Civitai models into ComfyUI/models/<targetDir>
  POST /shutdown   -> Cleanly terminate ComfyUI and unassign Colab runtime to stop billing immediately
"""

import json
import os
import shutil
import subprocess
import threading
import time
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("LANGBAI_BRIDGE_PORT", "8199"))
API_TOKEN = os.environ.get("LANGBAI_BRIDGE_TOKEN", "").strip()
ALLOW_NO_AUTH = os.environ.get("LANGBAI_ALLOW_NO_AUTH", "0") == "1"
COMFY_MODELS_DIR = os.path.realpath(os.environ.get("COMFY_MODELS_DIR", "/content/ComfyUI/models"))
SHUTDOWN_SENTINEL = os.environ.get("LANGBAI_SHUTDOWN_SENTINEL", "/tmp/langbai_shutdown_requested")
STARTED_AT = int(time.time() * 1000)

ALLOWED_MODEL_DIRS = {
    "checkpoints", "diffusion_models", "unet", "loras", "vae", "clip",
    "text_encoders", "controlnet", "upscale_models", "embeddings",
    "clip_vision", "ipadapter", "style_models", "ultralytics",
}

downloads = []
downloads_lock = threading.Lock()
active_targets = set()


def get_gpu_stats():
    try:
        out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.used,memory.total,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=3,
        ).strip()
        first = out.splitlines()[0]
        name, used_mb, total_mb, util = [p.strip() for p in first.split(",")]
        return {
            "gpuName": name,
            "gpuVramUsedGb": round(float(used_mb) / 1024.0, 2),
            "gpuVramTotalGb": round(float(total_mb) / 1024.0, 2),
            "gpuUtilPercent": int(float(util)),
        }
    except Exception:
        return {
            "gpuName": "Unknown GPU",
            "gpuVramUsedGb": 0.0,
            "gpuVramTotalGb": 0.0,
            "gpuUtilPercent": 0,
        }


def get_ram_stats():
    try:
        meminfo = {}
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for line in f:
                parts = line.split(":")
                if len(parts) == 2:
                    meminfo[parts[0].strip()] = int(parts[1].strip().split()[0])
        total_gb = round(meminfo.get("MemTotal", 0) / (1024 * 1024), 1)
        avail_gb = round(meminfo.get("MemAvailable", 0) / (1024 * 1024), 1)
        return {"systemRamTotalGb": total_gb, "systemRamUsedGb": round(total_gb - avail_gb, 1)}
    except Exception:
        return {"systemRamTotalGb": 0.0, "systemRamUsedGb": 0.0}


def get_disk_stats():
    usage = shutil.disk_usage("/content" if os.path.exists("/content") else "/")
    return {
        "diskTotalGb": round(usage.total / (1024**3), 1),
        "diskUsedGb": round(usage.used / (1024**3), 1),
    }


def download_worker(task, target_folder, dest_path):
    os.makedirs(target_folder, exist_ok=True)
    part_path = f"{dest_path}.{task['id']}.part"
    try:
        req = urllib.request.Request(task["url"], headers={"User-Agent": "Langbai-Colab-Bridge/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            total = int(resp.headers.get("Content-Length", "0") or 0)
            with downloads_lock:
                task["totalBytes"] = total
                task["status"] = "downloading"
            downloaded = 0
            t0 = time.time()
            with open(part_path, "wb") as out_f:
                while True:
                    chunk = resp.read(1024 * 1024)
                    if not chunk:
                        break
                    out_f.write(chunk)
                    downloaded += len(chunk)
                    elapsed = max(0.01, time.time() - t0)
                    speed_bps = downloaded / elapsed
                    with downloads_lock:
                        task["downloadedBytes"] = downloaded
                        task["speedMbps"] = round(speed_bps / (1024 * 1024), 2)
                        if total > 0:
                            task["progress"] = round(min(100.0, (downloaded / total) * 100.0), 1)
                            task["etaSeconds"] = int(max(0, (total - downloaded) / max(1.0, speed_bps)))
        os.replace(part_path, dest_path)
        with downloads_lock:
            task["progress"] = 100.0
            task["speedMbps"] = 0
            task["etaSeconds"] = 0
            task["status"] = "completed"
    except Exception as exc:
        try:
            if os.path.exists(part_path):
                os.unlink(part_path)
        except Exception:
            pass
        with downloads_lock:
            task["status"] = "failed"
            task["error"] = str(exc)
    finally:
        with downloads_lock:
            active_targets.discard(dest_path)


def trigger_colab_shutdown():
    time.sleep(0.8)
    try:
        with open(SHUTDOWN_SENTINEL, "w", encoding="utf-8") as f:
            f.write(str(int(time.time())))
    except Exception:
        pass
    try:
        subprocess.run(["pkill", "-f", "ComfyUI/main.py"], check=False)
    except Exception:
        pass
    try:
        from google.colab import runtime  # type: ignore
        runtime.unassign()
    except Exception:
        # Leave sentinel for notebook IPython cell to invoke runtime.unassign()
        pass


class BridgeHandler(BaseHTTPRequestHandler):
    def _send_json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self):
        if not API_TOKEN:
            return ALLOW_NO_AUTH
        return self.headers.get("Authorization") == f"Bearer {API_TOKEN}"

    def do_OPTIONS(self):
        self._send_json(200, {"ok": True})

    def do_GET(self):
        if not self._authorized():
            return self._send_json(401, {"error": "Unauthorized"})
        if self.path == "/telemetry":
            payload = {
                "runtimeActive": True,
                "startedAt": STARTED_AT,
                "uptimeSeconds": int((time.time() * 1000 - STARTED_AT) / 1000),
                **get_gpu_stats(),
                **get_ram_stats(),
                **get_disk_stats(),
            }
            with downloads_lock:
                payload["downloads"] = [dict(t) for t in downloads]
            return self._send_json(200, payload)
        return self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        if not self._authorized():
            return self._send_json(401, {"error": "Unauthorized"})
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length < 0 or length > 1024 * 1024:
                return self._send_json(400, {"error": "Invalid Content-Length"})
            raw = self.rfile.read(length) if length > 0 else b"{}"
            data = json.loads(raw.decode("utf-8") or "{}")
            if not isinstance(data, dict):
                return self._send_json(400, {"error": "Expected JSON object"})
        except Exception:
            return self._send_json(400, {"error": "Malformed JSON payload"})

        if self.path == "/download":
            url = str(data.get("url", "")).strip()
            if not url or not (url.startswith("http://") or url.startswith("https://")):
                return self._send_json(400, {"error": "Valid http/https url is required"})
            target_dir = str(data.get("targetDir", "checkpoints")).strip().strip("/\\")
            if target_dir not in ALLOWED_MODEL_DIRS:
                return self._send_json(400, {"error": f"Disallowed targetDir: {target_dir}"})
            raw_name = str(data.get("filename") or url.split("/")[-1].split("?")[0] or f"model_{int(time.time())}.safetensors")
            filename = os.path.basename(raw_name.replace("\\", "/"))
            if not filename or filename in (".", "..") or ".." in filename:
                return self._send_json(400, {"error": "Invalid filename"})

            target_folder = os.path.realpath(os.path.join(COMFY_MODELS_DIR, target_dir))
            dest_path = os.path.realpath(os.path.join(target_folder, filename))
            if not (dest_path.startswith(COMFY_MODELS_DIR + os.sep)):
                return self._send_json(400, {"error": "Target path escapes models directory"})

            with downloads_lock:
                if dest_path in active_targets:
                    return self._send_json(409, {"error": f"Already downloading {filename}"})
                active_targets.add(dest_path)
                task = {
                    "id": f"dl-{uuid.uuid4().hex[:8]}",
                    "filename": filename,
                    "targetDir": target_dir,
                    "url": url,
                    "progress": 0.0,
                    "downloadedBytes": 0,
                    "totalBytes": 0,
                    "speedMbps": 0.0,
                    "etaSeconds": 0,
                    "status": "queued",
                }
                downloads.insert(0, task)
            threading.Thread(target=download_worker, args=(task, target_folder, dest_path), daemon=True).start()
            return self._send_json(200, dict(task))

        if self.path == "/shutdown":
            threading.Thread(target=trigger_colab_shutdown, daemon=True).start()
            return self._send_json(202, {"ok": True, "message": "Colab shutdown requested; verify runtime disconnect in Colab tab."})

        return self._send_json(404, {"error": "Not found"})


if __name__ == "__main__":
    if not API_TOKEN and not ALLOW_NO_AUTH:
        raise SystemExit("[Langbai Colab Bridge] Refusing to start without LANGBAI_BRIDGE_TOKEN.")
    print(f"[Langbai Colab Bridge] Listening on 0.0.0.0:{PORT}")
    ThreadingHTTPServer(("0.0.0.0", PORT), BridgeHandler).serve_forever()
