@echo off
set PATH=%PATH%;C:\Program Files\nodejs\
set npm_config_legacy_peer_deps=true
call "C:\Program Files\nodejs\npm.cmd" run build > build_output.txt 2>&1
