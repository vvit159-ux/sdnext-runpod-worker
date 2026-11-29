#!/usr/bin/env bash
set -e
echo "=== Встановлення AI Студії ==="
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Створено файл .env з шаблону. Впишіть туди свої API-ключі!"
fi
npm install
echo ""
echo "=== Готово! ==="
echo "1. Заповніть ключі у файлі .env"
echo "2. Запустіть сайт командою: npm start"
