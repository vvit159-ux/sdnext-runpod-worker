import time
import base64
import requests
import runpod

SD_URL = "http://127.0.0.1:7860"

def wait_for_service():
    for _ in range(180):
        try:
            r = requests.get(f"{SD_URL}/sdapi/v1/sd-models", timeout=2)
            if r.status_code == 200:
                return True
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError("Таймаут запуску SD.Next")

wait_for_service()

def handler(job):
    job_input = job.get("input", {})
    endpoint = job_input.get("endpoint", "txt2img")
    payload = job_input.get("payload", {})

    if endpoint == "video":
        response = requests.post(f"{SD_URL}/sdapi/v1/video", json=payload, timeout=600)
        response.raise_for_status()
        res_data = response.json()

        video_file = res_data.get("file") or res_data.get("video")
        if video_file:
            file_res = requests.get(f"{SD_URL}/sdapi/v1/video/file", params={"file": video_file}, timeout=60)
            file_res.raise_for_status()
            video_b64 = base64.b64encode(file_res.content).decode("utf-8")
            return {"video": video_b64, "info": res_data}
        return res_data

    response = requests.post(f"{SD_URL}/sdapi/v1/{endpoint}", json=payload, timeout=300)
    response.raise_for_status()
    return response.json()

runpod.serverless.start({"handler": handler})
