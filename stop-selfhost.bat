@echo off
chcp 65001 >nul
title Ä«¸å´´×÷Ì¨ ¡¤ Í£Ö¹
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-selfhost.ps1"
pause
