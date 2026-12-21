# 一键出 Windows 安装包
# 两个坑都写在这：目标目录必须在本地盘（F 是映射盘，cargo 做硬链接时会卡死），
# 而且必须走 tauri build——直接 cargo build 编出来的 exe 会被判成开发模式，去连 localhost。

param([switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$target = 'C:\nf-target'

Push-Location $root
try {
  if (-not $SkipBuild) {
    $env:CARGO_TARGET_DIR = $target
    & npx tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "tauri build 失败" }

    # NSIS 脚本按 src-tauri\target\release 取 exe，从这里搬一份过去
    New-Item -ItemType Directory -Force -Path "$root\src-tauri\target\release" | Out-Null
    Copy-Item "$target\release\novel-forge.exe" "$root\src-tauri\target\release\novel-forge.exe" -Force
    Write-Output "exe：$([math]::Round((Get-Item "$root\src-tauri\target\release\novel-forge.exe").Length / 1MB, 2)) MB"
  }

  $mk = Join-Path $env:LOCALAPPDATA 'tauri\NSIS\Bin\makensis.exe'
  if (-not (Test-Path $mk)) { throw "找不到 makensis：$mk" }
  # 版本只有一个真源：package.json。这次就是栽在「nsi 里写死 0.1.31」——
  # 0.1.32 的代码打出来仍叫 0.1.31，装完版本号对不上。读出来传给 makensis，以后不会再漏。
  $ver = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
  if (-not $ver) { throw "读不到 package.json 的 version" }
  Write-Output "版本：$ver"
  & $mk /V2 /INPUTCHARSET UTF8 "/DAPP_VERSION=$ver" "/DAPP_VERSION4=$ver.0" "$root\installer\novel-forge.nsi"
  if ($LASTEXITCODE -ne 0) { throw "makensis 失败" }

  $expect = Join-Path $root "dist-installer\墨稿_${ver}_x64-setup.exe"
  if (-not (Test-Path $expect)) { throw "没生成预期文件：$expect" }
  $out = Get-Item $expect
  Write-Output "安装包：$($out.FullName)  $([math]::Round($out.Length / 1MB, 2)) MB"
} finally {
  Pop-Location
}
