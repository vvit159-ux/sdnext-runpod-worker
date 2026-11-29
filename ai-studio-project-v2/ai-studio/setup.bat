@echo off
chcp 65001 >nul
echo === Встановлення AI Студії ===
if not exist .env (
    copy .env.example .env
    echo Створено файл .env з шаблону. Будь ласка, впишіть туди свої API-ключі!
)
call npm install
echo.
echo === Готово! ===
echo 1. Відкрийте файл .env у Блокноті та вставте RUNPOD_API_KEY, RUNPOD_ENDPOINT_ID та LLM_API_KEY.
echo 2. Запустіть сайт командою: npm start
pause
