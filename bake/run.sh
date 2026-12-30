#!/bin/sh
set -eu
node bake/skin.mjs
for job in contact wrinkle; do
  "${CXX:-c++}" -O3 -std=c++17 -pthread "bake/$job.cpp" -o "build/$job"
  "build/$job"
done
"${PYTHON:-python3}" bake/pack.py
