@echo off
title Everquill - Roleplay Studio
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo Building Everquill for the first time...
  call npm run build
)
if "%1"=="" (
  node server.mjs 8080
) else (
  node server.mjs %1
)
pause
