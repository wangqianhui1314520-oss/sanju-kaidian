@echo off
setlocal
chcp 65001 >nul
title Sanju Kaidian (Next, LAN) - http://127.0.0.1:8840/
cd /d "%~dp0"
where python.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Python 3.10+ from https://www.python.org/ and tick "Add python.exe to PATH".
  pause
  exit /b 1
)
python -B -X utf8 serve_next.py --open --lan
if errorlevel 1 pause
