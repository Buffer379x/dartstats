FROM python:3.12-slim
RUN apt-get update -qq && apt-get install -y -qq sox ffmpeg > /dev/null && pip install -q --no-cache-dir torch torchaudio --index-url https://download.pytorch.org/whl/cpu && pip install -q --no-cache-dir qwen-tts==0.1.1 faster-whisper num2words
