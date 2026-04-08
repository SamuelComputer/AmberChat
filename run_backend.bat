@echo off
cd backend
call venv\Scripts\activate.bat
uvicorn config.asgi:application --host 127.0.0.1 --port 8000 --reload
hi