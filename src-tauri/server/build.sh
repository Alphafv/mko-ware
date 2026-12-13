#!/bin/zsh
set -e

HERE=${0:A:h}
WORK=${1:-$(mktemp -d)}
FORK=250947c35b8beae3ba33755bfad96246fe014c5f
LUAU=0.747

git clone --quiet https://gitlab.com/upio/roblox-live-lsp.git "$WORK/repo"
git -C "$WORK/repo" checkout --quiet $FORK
git clone --quiet --depth 1 --branch $LUAU https://github.com/luau-lang/luau "$WORK/luau"
git -C "$WORK/luau" apply "$HERE/luau.patch"
rm -rf "$WORK/repo/src/luau-lsp/luau" "$WORK/luau/.git"
mv "$WORK/luau" "$WORK/repo/src/luau-lsp/luau"
git -C "$WORK/repo" apply "$HERE/lsp.patch"

python3 -m venv "$WORK/venv"
"$WORK/venv/bin/pip" install --quiet --disable-pip-version-check cmake
"$WORK/venv/bin/cmake" -S "$WORK/repo/src/luau-lsp" -B "$WORK/build" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_ARCHITECTURES="arm64;x86_64" \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=10.15 \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$WORK/=" \
  -DCMAKE_CXX_FLAGS="-ffile-prefix-map=$WORK/=" \
  -DLSP_WERROR=OFF > "$WORK/configure.log"
"$WORK/venv/bin/cmake" --build "$WORK/build" --target Luau.LanguageServer.CLI --config Release -j 8 > "$WORK/compile.log"

strip -x "$WORK/build/luau-lsp"
codesign -f -s - "$WORK/build/luau-lsp"
cp "$WORK/build/luau-lsp" "${2:-$HERE/../lsp/luau-lsp}"
echo "built $(lipo -archs "$WORK/build/luau-lsp") in $WORK"
