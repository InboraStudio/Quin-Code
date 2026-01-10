@echo off
setlocal enabledelayedexpansion

REM QuinCode CLI Launcher
REM Usage: quin [options] [path]

REM Get the directory where this script is located
set "SCRIPT_DIR=%~dp0"
set "QUINCODE_EXE=%SCRIPT_DIR%..\QuinCode.exe"

REM Check if running from development or production
if not exist "%QUINCODE_EXE%" (
    REM Development mode - try to find in parent directories
    set "QUINCODE_EXE=%SCRIPT_DIR%..\release\win-unpacked\QuinCode.exe"
)

if not exist "%QUINCODE_EXE%" (
    echo Error: QuinCode executable not found.
    echo Please ensure QuinCode is properly installed.
    exit /b 1
)

REM Parse arguments
set "NEW_WINDOW=false"
set "TARGET_PATH="
set "SHOW_VERSION=false"

:parse_args
if "%~1"=="" goto end_parse
if /i "%~1"=="-n" set "NEW_WINDOW=true" & shift & goto parse_args
if /i "%~1"=="--new-window" set "NEW_WINDOW=true" & shift & goto parse_args
if /i "%~1"=="-v" set "SHOW_VERSION=true" & shift & goto parse_args
if /i "%~1"=="--version" set "SHOW_VERSION=true" & shift & goto parse_args
if /i "%~1"=="-h" goto show_help
if /i "%~1"=="--help" goto show_help

REM Assume it's a path
set "TARGET_PATH=%~1"
shift
goto parse_args

:end_parse

REM Show version
if "%SHOW_VERSION%"=="true" (
    echo QuinCode CLI version 1.2.4
    exit /b 0
)

REM Build command arguments
set "ARGS="

if "%NEW_WINDOW%"=="true" (
    set "ARGS=!ARGS! --new-window"
)

if not "%TARGET_PATH%"=="" (
    REM Convert relative path to absolute
    pushd "%CD%"
    if exist "%TARGET_PATH%" (
        cd /d "%TARGET_PATH%" 2>nul
        if errorlevel 1 (
            REM It's a file, get its directory and filename
            for %%F in ("%TARGET_PATH%") do (
                set "ABS_PATH=%%~fF"
            )
        ) else (
            REM It's a directory
            set "ABS_PATH=%CD%"
        )
    ) else (
        REM Path doesn't exist, pass as-is for Electron to handle
        set "ABS_PATH=%TARGET_PATH%"
    )
    popd
    
    REM Determine if file or folder
    if exist "!ABS_PATH!\" (
        set "ARGS=!ARGS! --folder=\"!ABS_PATH!\""
    ) else (
        set "ARGS=!ARGS! --file=\"!ABS_PATH!\""
    )
) else (
    REM No path specified, open current directory
    set "ARGS=!ARGS! --folder=\"%CD%\""
)

REM Launch QuinCode
start "" "%QUINCODE_EXE%" %ARGS%
exit /b 0

:show_help
echo QuinCode CLI - Launch QuinCode from command line
echo.
echo Usage: quin [options] [path]
echo.
echo Options:
echo   -n, --new-window    Open a new window
echo   -v, --version       Show version
echo   -h, --help          Show this help
echo.
echo Examples:
echo   quin .              Open current directory
echo   quin file.js        Open a file
echo   quin C:\project     Open a folder
echo   quin -n .           Open current directory in new window
exit /b 0
