@echo off
cd /d "%~dp0"
echo Starting NPGrand TSC TE244 Print Agent...
node print-agent.js %*
pause
