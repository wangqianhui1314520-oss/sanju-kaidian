@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
python -B -X utf8 configure_ai.py
pause
