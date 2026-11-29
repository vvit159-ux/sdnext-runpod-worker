FROM nvidia/cuda:12.1.1-cudnn8-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y git python3 python3-pip python3-venv libgl1 libglib2.0-0 ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN git clone https://github.com/vladmandic/sdnext.git /app/sdnext
WORKDIR /app/sdnext

RUN pip3 install --no-cache-dir torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu121
RUN pip3 install --no-cache-dir runpod requests

COPY handler.py /app/sdnext/handler.py

CMD bash -c "python3 launch.py --listen --port 7860 --api --skip-install --models-dir /runpod-volume/models & python3 handler.py"
