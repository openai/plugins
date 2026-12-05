@echo off
setlocal DisableDelayedExpansion

rem Use the runtime selected by Codex, preserving its path and all arguments.
rem Exit the dedicated shell with Node's status, without delayed expansion.
if defined CODEX_MCP_NODE_PATH ("%CODEX_MCP_NODE_PATH%" %* & exit)

node %*
exit /b %ERRORLEVEL%
