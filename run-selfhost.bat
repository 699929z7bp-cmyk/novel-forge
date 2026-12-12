@echo off
chcp 65001 >nul
title 墨稿创作台 · 自托管启动
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-selfhost.ps1" -KeepOpen
