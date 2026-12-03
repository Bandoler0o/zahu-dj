#!/bin/bash
cd "$(dirname "$0")"
echo "Instalando dependencias (solo la primera vez)..."
npm install || { echo "Error: instala Node.js desde https://nodejs.org"; read; exit 1; }
echo "Creando la app para Mac..."
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --publish never || { echo "Error al construir"; read; exit 1; }
echo "LISTO. El .dmg está en la carpeta dist."
open dist
