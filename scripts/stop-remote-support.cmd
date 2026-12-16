@echo off
rem Stands down tonight's remote-support window early. AnyDesk will not reopen on its own
rem until tomorrow at 1:15 AM. If AnyDesk is open right now, close it yourself as usual.
set BACKUPS=%~dp0..\backups
if not exist "%BACKUPS%" mkdir "%BACKUPS%"
for /f "tokens=2 delims==" %%d in ('wmic os get localdatetime /value') do set DT=%%d
echo %DT:~0,4%-%DT:~4,2%-%DT:~6,2%> "%BACKUPS%\anydesk.paused-today"
echo Remote support stood down for tonight. It will resume tomorrow at 1:15 AM.
pause
