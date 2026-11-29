# AI Студія — Швидкий старт (Десктоп + Мобільна версія)

## Вміст архіву
1. `sdnext-runpod-worker/` — файли для складання Docker-контейнера SD.Next під RunPod Serverless (`Dockerfile`, `handler.py`, `.github/workflows/docker.yml`).
2. `ai-studio/` — повний вебдодаток (Node.js + Express + адаптивний фронтенд + PWA маніфест + адмін-панель).

## Як запустити сайт локально
1. Встановіть **Node.js 20+** з https://nodejs.org
2. Перейдіть у папку `ai-studio` та запустіть скрипт встановлення:
   - **Windows:** двічі клікніть `setup.bat`
   - **Linux / macOS:** виконайте `chmod +x setup.sh && ./setup.sh`
3. Відкрийте створений файл `.env` і впишіть ваші ключі:
   - `RUNPOD_API_KEY` та `RUNPOD_ENDPOINT_ID`
   - `LLM_API_KEY` (OpenRouter / Groq)
   - `ADMIN_PASSWORD` (пароль для `/admin.html`)
4. Запустіть сервер:
   ```bash
   npm start
   ```
5. Відкрийте у браузері (на ПК або смартфоні в локальній мережі):
   - Головний сайт: `http://localhost:3000`
   - Адмін-панель: `http://localhost:3000/admin.html`
