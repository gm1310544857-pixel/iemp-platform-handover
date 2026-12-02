@echo off
"%~dp0python\python.exe" -B "%~dp0launch.py" %*
exit /b %errorlevel%
