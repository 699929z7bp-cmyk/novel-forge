# 停止墨稿创作台：natapp 通道 / 免费通道 / 本机服务
$dataDir = Join-Path $env:LOCALAPPDATA 'novel-forge-server'
Write-Host '停止 natapp 通道...'
Get-CimInstance Win32_Process -Filter "Name='natapp.exe'" -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host '停止免费通道...'
Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match 'localhost\.run' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Host '停止本机服务...'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match 'src/index.ts' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-Item (Join-Path $dataDir 'public-url.txt') -ErrorAction SilentlyContinue
Write-Host '已停止。'