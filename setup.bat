@echo off
set PATH=%PATH%;C:\Program Files\nodejs

echo Setting up frontend...
cd frontend
if not exist "package.json" (
    call npx --yes create-vite@latest . --template react-ts
)
call npm install
call npm install -D tailwindcss@3 postcss autoprefixer
call npx tailwindcss init -p
call npm install framer-motion zustand react-router-dom lucide-react react-use-websocket
cd ..

echo Setting up backend...
cd backend
if not exist "venv\Scripts\activate.bat" (
    python -m venv venv
)
call venv\Scripts\activate.bat
pip install django djangorestframework channels djangorestframework-simplejwt uvicorn channels-redis
if not exist "manage.py" (
    django-admin startproject config .
    python manage.py startapp users
    python manage.py startapp chat
)
cd ..

echo Done!
