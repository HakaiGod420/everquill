@echo off
rem Opens a UAC prompt and fixes the Windows Firewall rules so phones on the same Wi-Fi can reach Everquill (port 8080).
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%~dp0tools\allow-lan.ps1'"
echo.
echo If a User Account Control prompt appeared, click Yes. The result is written to tools\allow-lan.log
pause
