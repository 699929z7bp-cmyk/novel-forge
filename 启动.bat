@echo off
chcp 936 >nul
cd /d "%~dp0"
netstat -ano | findstr ":5273" | findstr "LISTENING" >nul 2>&1
if %errorlevel%==0 (
  echo �����Ѿ����ܣ�ֱ�Ӵ��������
  start "" "http://localhost:5273/"
  exit /b
)
echo �������� С˵���� ...
start "novel-forge dev" cmd /k "npm run dev"
timeout /t 5 /nobreak >nul
start "" "http://localhost:5273/"
echo ������Ѵ򿪣����������µ����Ĵ�����Ǹ����ڱ�ء�
timeout /t 3 /nobreak >nul