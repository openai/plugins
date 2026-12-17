@echo off
setlocal EnableDelayedExpansion
rem Keep the private dashboard session on loopback, even with a proxy.
if not "!NO_PROXY!"=="*" set "NO_PROXY=127.0.0.1,!NO_PROXY!"

if not defined NODE_USE_ENV_PROXY (
  if defined HTTPS_PROXY set "NODE_USE_ENV_PROXY=1"
  if defined HTTP_PROXY set "NODE_USE_ENV_PROXY=1"
)

rem Node startup errors can include proxy credentials. Probe the same runtime
rem privately before launching the server with its original stdio and arguments.
set "node_exe=node"
if defined CODEX_MCP_NODE_PATH set "node_exe=!CODEX_MCP_NODE_PATH!"
if "!NODE_USE_ENV_PROXY!"=="1" (
  "!node_exe!" -e "require('node:http'); require('node:https')" <nul >nul 2>&1
  if errorlevel 1 (
    echo Node startup failed. Check the Node runtime and HTTP_PROXY / HTTPS_PROXY settings. 1>&2
    exit /b 1
  )
)

setlocal DisableDelayedExpansion
"%node_exe%" %*
exit /b %ERRORLEVEL%
