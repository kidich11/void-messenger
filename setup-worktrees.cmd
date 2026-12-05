@echo off
setlocal

rem ==================================================================
rem  VOID messenger - parallel worktree bootstrap
rem
rem  Creates two isolated git worktrees (outside OneDrive) so two
rem  coding agents can edit the project at the same time without
rem  overwriting each other and without port collisions.
rem
rem  Usage:  setup-worktrees.cmd
rem          setup-worktrees.cmd "D:\other\root"
rem
rem  Messages are ASCII on purpose: cmd.exe reads .cmd files in the
rem  OEM codepage, Cyrillic literals come out as garbage.
rem ==================================================================

set "WT_ROOT=%USERPROFILE%\void-wt"
if "%~1" neq "" set "WT_ROOT=%~1"

where git >nul 2>nul
if errorlevel 1 (
  echo [ERROR] git not found in PATH.
  echo         Install it with:  winget install -e --id Git.Git
  echo         Then open a NEW terminal and run this script again.
  exit /b 1
)

cd /d "%~dp0"

rem ---------- 1. repository + baseline commit -----------------------
if not exist ".git" (
  echo [1/4] git init
  git init -b main >nul
  if errorlevel 1 ( echo [ERROR] git init failed & exit /b 1 )
)

git config user.name  >nul 2>nul || git config user.name  "void-dev"
git config user.email >nul 2>nul || git config user.email "dev@void.local"

git rev-parse --verify HEAD >nul 2>nul
if errorlevel 1 (
  echo [1/4] baseline commit on main
  git add -A
  git commit -q -m "chore: baseline before parallel work"
  if errorlevel 1 ( echo [ERROR] baseline commit failed & exit /b 1 )
) else (
  echo [1/4] repository already has commits
)

git worktree prune >nul 2>nul

rem ---------- 2..4. worktrees ---------------------------------------
call :make agent-a 3001
if errorlevel 1 exit /b 1
call :make agent-b 3002
if errorlevel 1 exit /b 1

echo.
echo ================= DONE ==================
echo   main     : %CD%              port 3000
echo   agent-a  : %WT_ROOT%\agent-a port 3001
echo   agent-b  : %WT_ROOT%\agent-b port 3002
echo.
echo   Start a server inside a worktree with its run.cmd
echo   Give each agent its own folder as the working directory.
echo   Merge into main one branch at a time, see AGENTS.md.
echo =========================================
exit /b 0

rem ------------------------------------------------------------------
rem  make ^<branch^> ^<port^>
rem ------------------------------------------------------------------
:make
set "BR=%~1"
set "PORT=%~2"
set "DIR=%WT_ROOT%\%BR%"

if exist "%DIR%\.git" (
  echo [skip] %DIR% already exists
  exit /b 0
)

echo [2/4] worktree %DIR%  ^(branch %BR%^)
git worktree add "%DIR%" -b "%BR%" main
if errorlevel 1 (
  echo [ERROR] could not create worktree for %BR%.
  echo         If the branch exists, run:  git branch -D %BR%
  exit /b 1
)

pushd "%DIR%" || exit /b 1
echo [3/4] npm ci in %BR%
call npm ci --no-audit --no-fund
if errorlevel 1 (
  echo [WARN] npm ci failed in %BR% - run it manually before starting the server.
)

rem ---------- per-worktree launcher with its own port ---------------
echo [4/4] run.cmd ^(PORT=%PORT%^)
>  run.cmd echo @echo off
>> run.cmd echo set PORT=%PORT%
>> run.cmd echo node server.js
popd

exit /b 0
