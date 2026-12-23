#!/bin/zsh
# Blender 烘焙出的 PNG 转成 WebP（近无损，单通道误差不超过 4/255），转完删掉 PNG。
# 不能用普通有损压缩：机器人贴图的 R/G 通道分别存 AO 和磨损，会互相串扰。
# 需要 cwebp：brew install webp
set -e
cd -- "$(dirname -- "$0")/../public/assets"
for f in *.png(N); do (cwebp -quiet -near_lossless 40 -z 6 "$f" -o "${f%.png}.webp" && rm "$f" && echo "$f -> ${f%.png}.webp") & done
wait
