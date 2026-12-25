#!/bin/bash
# Rebuilds vendor/qpdf/qpdf.{js,wasm} from the official qpdf release.
# Only needed to upgrade qpdf. Requires emsdk 4.0.23, cmake and ninja on PATH.
#
# The builds on npm lack working C++ exceptions inside libqpdf, so they reject
# slightly damaged PDFs that qpdf can normally repair. -fwasm-exceptions fixes that.
#
# Usage: tools/build-qpdf.sh <empty work folder>
set -euo pipefail

VERSION=12.4.4
SHA256=a01a144904e591f075ffb9e9e559efb52996279badd88ac46d662d3bbc5e36ef
WORK=$(cd "$1" && pwd)
APP=$(cd "$(dirname "$0")/.." && pwd)
FLAGS="-O2 -fwasm-exceptions -sUSE_ZLIB=1 -sUSE_LIBJPEG=1"

cd "$WORK"
[ -f qpdf.tar.gz ] || curl -sfL "https://github.com/qpdf/qpdf/releases/download/v$VERSION/qpdf-$VERSION.tar.gz" -o qpdf.tar.gz
echo "$SHA256  qpdf.tar.gz" | shasum -a 256 -c -
mkdir -p src && tar xzf qpdf.tar.gz -C src
SRC="$WORK/src/qpdf-$VERSION"

embuilder build zlib libjpeg
SYSROOT=$(em-config CACHE)/sysroot
JPEG=$(ls "$SYSROOT"/lib/wasm32-emscripten/libjpeg*.a | head -1)

emcmake cmake -S "$SRC" -B build -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_FLAGS="$FLAGS" -DCMAKE_CXX_FLAGS="$FLAGS" \
  -DBUILD_SHARED_LIBS=OFF -DBUILD_DOC=OFF \
  -DUSE_IMPLICIT_CRYPTO=OFF -DREQUIRE_CRYPTO_NATIVE=ON -DRANDOM_DEVICE=/dev/urandom \
  -DZLIB_H_PATH="$SYSROOT/include" -DZLIB_LIB_PATH="$SYSROOT/lib/wasm32-emscripten/libz.a" \
  -DLIBJPEG_H_PATH="$SYSROOT/include" -DLIBJPEG_LIB_PATH="$JPEG"
cmake --build build --target libqpdf -j "${JOBS:-4}"

em++ $FLAGS -std=c++20 -I "$SRC/include" "$SRC/qpdf/qpdf.cc" \
  "$(find build -name libqpdf.a)" \
  -sMODULARIZE=1 -sEXPORT_NAME=createQpdf -sENVIRONMENT=worker,node \
  -sINVOKE_RUN=0 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=5MB \
  -sEXPORTED_RUNTIME_METHODS=callMain,FS \
  -sINCOMING_MODULE_JS_API=locateFile,print,printErr,wasmBinary \
  -o qpdf.js

cp qpdf.js qpdf.wasm "$APP/vendor/qpdf/"
ls -l "$APP/vendor/qpdf/"
