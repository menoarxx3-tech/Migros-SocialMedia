@echo off
setlocal
title MIGROS AI HUB
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 goto oldnode

if not exist ".env" copy ".env.example" ".env" >nul

rem Install when node_modules is missing or older than the lock file.
node -e "const f=require('fs');try{process.exit(f.statSync('node_modules/.package-lock.json').mtimeMs>=f.statSync('package-lock.json').mtimeMs?0:1)}catch{process.exit(1)}"
if errorlevel 1 (
  echo Po instalohen varesite. Hera e pare zgjat disa minuta...
  call npm install --omit=dev --no-fund --no-audit
  if errorlevel 1 goto noinstall
)

echo.
echo MIGROS AI HUB po niset. Mbajeni kete dritare hapur. Per ta ndalur shtypni Ctrl+C.
echo.
node --disable-warning=ExperimentalWarning server.js --open
if errorlevel 1 (
  echo.
  echo Aplikacioni u ndal me gabim. Lexoni mesazhin me siper.
  pause
)
exit /b

:nonode
echo Node.js nuk u gjet. Instaloni versionin LTS nga https://nodejs.org dhe hapeni perseri kete skedar.
start "" https://nodejs.org
pause
exit /b 1

:oldnode
echo Nevojitet Node.js 22.13 ose me i ri. Perditesojeni nga https://nodejs.org
pause
exit /b 1

:noinstall
echo Instalimi deshtoi. Kontrolloni internetin dhe provoni perseri.
pause
exit /b 1
