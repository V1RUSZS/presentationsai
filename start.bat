@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не установлен. Скачайте LTS-версию на https://nodejs.org, установите и запустите этот файл снова.
  pause
  exit /b
)
if not exist node_modules (
  echo Первый запуск: устанавливаю зависимости, подождите пару минут...
  call npm install
)
echo.
echo Приложение откроется на http://localhost:3000
start "" http://localhost:3000
call npm run dev
pause
