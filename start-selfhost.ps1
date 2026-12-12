# 墨稿创作台 · 自托管一键启动
# 双击 run-selfhost.bat：起服务 -> 打公网通道 -> 打印地址
param([switch]$KeepOpen)

$ErrorActionPreference = 'Stop'
$root    = Split-Path -Parent $MyInvocation.MyCommand.Path
$srvDir  = Join-Path $root 'server'
$dataDir = Join-Path $env:LOCALAPPDATA 'novel-forge-server'
$nkDir   = Join-Path $env:USERPROFILE 'natapp'
$nkExe   = Join-Path $nkDir 'natapp.exe'
$nkJson  = Join-Path $nkDir 'tunnels.json'
$nkLog   = Join-Path $nkDir 'natapp-run.log'

New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
function Say($m) { Write-Host $m }

function Read-Shared($p) {
  if (-not (Test-Path $p)) { return '' }
  try {
    $fs = New-Object IO.FileStream($p, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    $sr = New-Object IO.StreamReader($fs, [Text.Encoding]::GetEncoding(936))
    $t = $sr.ReadToEnd(); $sr.Close(); $fs.Close()
    return $t
  } catch { return '' }
}

function Test-Url($u) {
  try { $r = Invoke-WebRequest ($u.TrimEnd('/') + '/health') -UseBasicParsing -TimeoutSec 10; if ($r.StatusCode -eq 200) { return $true } } catch { }
  return $false
}

# ---- 端口：跟 natapp 隧道里配的本地端口保持一致 ----
$port = 8787
$forwarding = ''
if (Test-Path $nkJson) {
  try {
    $j = Get-Content $nkJson -Raw | ConvertFrom-Json
    $t0 = @($j.tunnels)[0]
    if ($t0.local -match ':(\d+)') { $port = [int]$Matches[1] }
    if ($t0.forwarding) { $forwarding = [string]$t0.forwarding }
  } catch { }
}

# ---- 1. 本机服务 ----
$up = $false
try { $r = Invoke-WebRequest "http://127.0.0.1:$port/health" -UseBasicParsing -TimeoutSec 3; if ($r.StatusCode -eq 200) { $up = $true } } catch { }
if ($up) {
  Say "[1/3] 服务已在运行  http://localhost:$port"
} else {
  Say "[1/3] 启动服务（端口 $port）..."
  $cmd = "set PORT=$port&& node src/index.ts > `"$dataDir\out.log`" 2>&1"
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory $srvDir -WindowStyle Hidden | Out-Null
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Seconds 1
    try { $r = Invoke-WebRequest "http://127.0.0.1:$port/health" -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $up = $true; break } } catch { }
  }
  if (-not $up) { Say "服务没起来，看日志：$dataDir\out.log"; exit 1 }
  Say "      就绪  http://localhost:$port"
}

# ---- 2. 公网通道 ----
Say '[2/3] 打通公网地址...'
if ((Test-Path $nkExe) -and (Test-Path $nkJson)) {
  $procs = Get-CimInstance Win32_Process -Filter "Name='natapp.exe'" -ErrorAction SilentlyContinue
  if ($procs -and $forwarding -and (Test-Url $forwarding)) {
    Say "[2/3] natapp 通道已在跑"
  } else {
    if ($procs) { $procs | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Seconds 2 }
    Remove-Item $nkLog -ErrorAction SilentlyContinue
    $tok = ''
    try { $tok = [string](@((Get-Content $nkJson -Raw | ConvertFrom-Json).tunnels)[0].authtoken) } catch { }
    # 用 bat 传参更稳（cmd /c 拼长串在部分环境会解析失败）
    $batPath = Join-Path $nkDir 'run-tunnel.bat'
    $bat = "@echo off`r`ncd /d `"$nkDir`"`r`n`"$nkExe`" -authtoken=$tok -log=stdout > `"$nkLog`" 2>&1`r`n"
    [IO.File]::WriteAllText($batPath, $bat, [Text.Encoding]::GetEncoding(936))
    Start-Process -FilePath $batPath -WindowStyle Hidden | Out-Null
    $forwarding = ''
    for ($i = 0; $i -lt 35; $i++) {
      Start-Sleep -Seconds 1
      $t = Read-Shared $nkLog
      if ($t -match 'forwarding=(http[^ ]+)') { $forwarding = $Matches[1]; break }
    }
    if (-not $forwarding) { Say "natapp 没连上，看日志：$nkLog"; exit 1 }
    try {
      $j = Get-Content $nkJson -Raw | ConvertFrom-Json
      $j.tunnels[0].forwarding = $forwarding
      ($j | ConvertTo-Json -Depth 4) | Set-Content -Path $nkJson -Encoding UTF8
    } catch { }
    Say '[2/3] natapp 通道已连通'
  }
} else {
  # 没有 natapp 客户端时退回 localhost.run
  $existing = Join-Path $dataDir 'public-url.txt'
  $alive = $false
  if (Test-Path $existing) {
    $u = (Get-Content $existing -Raw).Trim()
    if ($u -and (Test-Url $u)) { $forwarding = $u; $alive = $true; Say '[2/3] 免费通道已在跑' }
  }
  if (-not $alive) {
    Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -match 'localhost\.run' } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
    $tOut = Join-Path $dataDir 'tunnel-out.log'
    Remove-Item $tOut -ErrorAction SilentlyContinue
    $sshExe = Join-Path $env:WINDIR 'System32\OpenSSH\ssh.exe'
    Start-Process -FilePath $sshExe -WindowStyle Hidden -ArgumentList @(
      '-T', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=NUL',
      '-o', 'ServerAliveInterval=30', '-o', 'ExitOnForwardFailure=yes',
      '-R', "80:localhost:$port", 'nokey@localhost.run'
    ) -RedirectStandardOutput $tOut -RedirectStandardError (Join-Path $dataDir 'tunnel-err.log') | Out-Null
    for ($i = 0; $i -lt 40; $i++) {
      Start-Sleep -Seconds 1
      $t = Read-Shared $tOut
      if ($t -match 'https://[a-z0-9]+\.app\.lhr\.life') { $forwarding = $Matches[0]; break }
    }
    if (-not $forwarding) { Say '免费通道没拿到地址，看日志：' + $tOut; exit 1 }
    Set-Content -Path $existing -Value $forwarding -Encoding UTF8
  }
}

# ---- 3. 结果 ----
Say ''
Say '========================================'
Say " 本机打开： http://localhost:$port"
Say " 发给别人： $forwarding"
Say '========================================'
Say ''
Say '把上面那条地址发给别人，他打开就能注册、写稿、同步、协作，不用装任何东西。'
Say '关掉窗口不影响使用（服务在后台跑）。停止请双击 stop-selfhost.bat。'
if ($KeepOpen) {
  Say ''
  [void](Read-Host '按回车关闭窗口')
}