#!/usr/bin/env bash
set -euo pipefail

g++ -std=c++14 -O2 -fno-exceptions -fno-rtti -Wall -Wextra \
    ruleta_server.cpp -o ruleta_server

echo "Build OK: ./ruleta_server"
