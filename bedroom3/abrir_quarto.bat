@echo off
title Simulador 3D do Quarto
cd /d "%~dp0"
echo Iniciando servidor local do Quarto 3D em http://localhost:8765 ...
start "" http://localhost:8765
python -m http.server 8765
pause
