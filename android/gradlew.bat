@rem Gradle wrapper script for Windows
@if "%DEBUG%" == "" @echo off
set APP_HOME=%~dp0
where gradle >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  gradle -p "%APP_HOME%" %*
  exit /b %ERRORLEVEL%
)
echo Gradle not found in PATH. Open the android/ folder in Android Studio or install Gradle 8.7+.
exit /b 1
