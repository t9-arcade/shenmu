@echo off
cd /d "%~dp0web"
echo Starting Shenmu PC Web server at http://0.0.0.0:18080 (localhost / LAN IP) ...
start "" http://localhost:18080
python "%~dp0tools\serve.py" 18080 --bind 0.0.0.0
