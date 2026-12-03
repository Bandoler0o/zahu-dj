@echo off
title Construir ZAHU DJ para Windows
echo Instalando dependencias (solo la primera vez)...
call npm install || goto err
echo Creando el ejecutable...
call npx electron-builder --win --publish never || goto err
echo.
echo LISTO. El instalador y la version portable estan en la carpeta "dist".
start "" dist
pause
exit /b 0
:err
echo Ha ocurrido un error. Comprueba que tienes Node.js instalado (https://nodejs.org).
pause
