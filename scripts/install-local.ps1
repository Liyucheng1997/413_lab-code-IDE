# 把刚打包好的安装包静默装到本机：覆盖已安装的图灵IDE（或改名前的 Lumen IDE），装在哪就装回哪，装完重新打开
# 用法：powershell -File scripts/install-local.ps1 -Setup dist\Turing-IDE-Setup-2.0.0.exe -Version 2.0.0
# 本机没装过就跳过。IDE 里有未保存的文件时会等你处理，不会强行结束进程
param([Parameter(Mandatory)][string]$Setup, [Parameter(Mandatory)][string]$Version)
$ErrorActionPreference = 'Stop'

$keys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
$find = { Get-ChildItem $keys -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath } |
          Where-Object { $_.DisplayName -match '^(图灵IDE|Lumen IDE)' -and $_.UninstallString } | Select-Object -First 1 }

$app = & $find
if (-not $app) { Write-Host '本机没有安装图灵IDE，跳过本地更新。'; exit 0 }
if ($app.UninstallString -notmatch '^"?(.+?)\\Uninstall [^\\"]+\.exe"?') { throw "看不懂卸载路径：$($app.UninstallString)" }
$dir = $Matches[1]
$allUsers = $app.UninstallString -match '/allusers'
Write-Host "本地 $($app.DisplayName) $($app.DisplayVersion) → 图灵IDE $Version（$dir）"

# 只关从安装目录启动的 IDE，不影响从源码运行的实例
$running = { Get-Process -Name 'TuringIDE', 'Lumen IDE' -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($dir + '\') } }
if (& $running) {
  Write-Host '正在关闭 IDE；如果弹出保存提示，请先处理…'
  & $running | ForEach-Object { $null = $_.CloseMainWindow() }
  for ($i = 0; $i -lt 60 -and (& $running); $i++) { Start-Sleep -Seconds 1 }
  if (& $running) { throw 'IDE 还没有关闭（可能有未保存的文件），已取消本地更新。' }
}

# /D= 必须放最后、路径不加引号（NSIS 的规矩）
$argv = @('/S')
if ($allUsers) { $argv += '/allusers' }
$argv += "/D=$dir"
$p = if ($allUsers) { Start-Process (Resolve-Path $Setup) -ArgumentList $argv -Verb RunAs -Wait -PassThru }
     else { Start-Process (Resolve-Path $Setup) -ArgumentList $argv -Wait -PassThru }
if ($p.ExitCode -ne 0) { throw "安装程序退出码 $($p.ExitCode)" }

$now = (& $find).DisplayVersion
if ($now -ne $Version) { throw "装完后本地版本是 $now，不是 $Version" }
Start-Process (Join-Path $dir 'TuringIDE.exe')
Write-Host "本地已更新到 $Version 并重新打开。"
