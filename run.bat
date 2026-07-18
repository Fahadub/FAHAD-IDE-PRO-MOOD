@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul 2>nul
title FAHAD IDE PRO MOOD - Starting...
color 0A

echo ============================================
echo   FAHAD IDE PRO MOOD - Startup Manager
echo ============================================
echo.

:: Navigate to script directory
cd /d "%~dp0"

:: Install/update dependencies
echo [1/4] Installing/Updating dependencies...
call npm install --no-audit --no-fund >nul 2>nul
echo      Dependencies ready.
echo.

:: Check .env file
echo [2/4] Checking configuration...
if not exist ".env" (
    echo      WARNING: .env file not found! Copying from .env.example...
    copy ".env.example" ".env" >nul 2>nul
    echo      Please edit .env with your API key before using.
) else (
    echo      .env found - OK.
)
echo.

:: Find a free port starting from 4000, incrementing by 1 up to 4009
echo [3/4] Finding available port...
set FOUND_PORT=0
for /l %%P in (4000,1,4009) do (
    if !FOUND_PORT! equ 0 (
        netstat -ano | findstr ":%%P " | findstr "LISTENING" >nul 2>nul
        if errorlevel 1 (
            set FOUND_PORT=%%P
        )
    )
)
if %FOUND_PORT% equ 0 (
    echo      All ports 4000-4009 are in use!
    echo      Please free a port and try again.
    pause
    exit /b 1
)
echo      Using port: %FOUND_PORT%
set PORT=%FOUND_PORT%
echo.

:: Start the server
echo [4/4] Starting FAHAD IDE PRO MOOD on http://localhost:%FOUND_PORT% ...
echo.
echo ============================================
echo   SERVER RUNNING - http://localhost:%FOUND_PORT%
echo   Press Ctrl+C to stop
echo   Or close this window
echo ============================================
echo.

start "" http://localhost:%FOUND_PORT%
node --max-old-space-size=1024 server.js

:: If server crashes or stops, offer restart or shutdown
echo.
echo ============================================
echo   SERVER STOPPED
echo ============================================
echo.
echo [R] Restart Server
echo [S] Shutdown (kill all node processes)
echo [X] Exit
echo.
choice /C RSX /N /M "Choose (R/S/X): "
if errorlevel 3 goto :end
if errorlevel 2 goto :shutdown
if errorlevel 1 goto :restart

:shutdown
echo.
echo Shutting down all node processes...
taskkill /F /IM node.exe >nul 2>nul
echo      All node processes stopped.
timeout /t 1 /nobreak >nul
goto :end

:restart
echo.
echo Restarting FAHAD IDE PRO MOOD...
timeout /t 1 /nobreak >nul
:: Find free port again
set FOUND_PORT=0
for /l %%P in (4000,1,4009) do (
    if !FOUND_PORT! equ 0 (
        netstat -ano | findstr ":%%P " | findstr "LISTENING" >nul 2>nul
        if errorlevel 1 (
            set FOUND_PORT=%%P
        )
    )
)
if %FOUND_PORT% equ 0 (
    echo      All ports 4000-4009 are in use!
    echo      Killing old node processes and retrying...
    taskkill /F /IM node.exe >nul 2>nul
    timeout /t 2 /nobreak >nul
    set FOUND_PORT=4000
)
set PORT=%FOUND_PORT%
cd /d "%~dp0"
call npm install --no-audit --no-fund >nul 2>nul
start "" http://localhost:%FOUND_PORT%
node --max-old-space-size=1024 server.js
goto :end

:end
exit /b 0
