#Requires -Version 5.1
<#
  mdynote Windows 打包脚本

  做的事：
    1. 读 apps\desktop\src-tauri\tauri.conf.json 的 version
    2. 把版本号同步进同目录的 Cargo.toml（两处不一致会导致 cargo 元数据和安装包对不上）
    3. 跑前端测试（可用 -SkipTests 跳过）
    4. npm run tauri:build 出 NSIS 安装包
    5. 打印安装包的项目相对路径、大小、SHA256，并清掉旧版本安装包

  用法：
    scripts\pack.bat                 完整流程（推荐，双击也行）
    scripts\pack.bat --skip-tests    只打包
    scripts\pack.bat --keep-old      保留旧版本安装包

  退出码：0 成功，非 0 为失败（测试没过 / 打包失败 / 找不到产物）
#>
[CmdletBinding()]
param(
  [switch]$SkipTests,
  [switch]$KeepOld
)

$ErrorActionPreference = 'Stop'

$repo      = Split-Path -Parent $PSScriptRoot
$tauriConf = Join-Path $repo 'apps\desktop\src-tauri\tauri.conf.json'
$cargoToml = Join-Path $repo 'apps\desktop\src-tauri\Cargo.toml'
$nsisDir   = Join-Path $repo 'apps\desktop\src-tauri\target\release\bundle\nsis'
$appDir    = Join-Path $repo 'apps\desktop'

function Step([string]$msg) { Write-Host "[pack] $msg" -ForegroundColor Cyan }
function Ok([string]$msg) { Write-Host "[pack] $msg" -ForegroundColor Green }
function Fail([string]$msg) {
  Write-Host "[pack] $msg" -ForegroundColor Red
  exit 1
}

# 双击运行 .bat 时 PATH 里可能没有 node / cargo，补上常见的安装位置。
$env:Path = "C:\Program Files\nodejs;$env:USERPROFILE\.cargo\bin;$env:Path"

if (-not (Test-Path -LiteralPath $tauriConf)) { Fail "找不到 $tauriConf" }
if (-not (Test-Path -LiteralPath $cargoToml)) { Fail "找不到 $cargoToml" }
if (-not (Test-Path -LiteralPath (Join-Path $repo 'node_modules'))) {
  Fail '找不到 node_modules，先在仓库根目录执行 npm install'
}

# ---------- 1. 读版本号 ----------
$version = (Get-Content -Raw -LiteralPath $tauriConf | ConvertFrom-Json).version
if ([string]::IsNullOrWhiteSpace($version)) {
  Fail 'tauri.conf.json 里没有 version'
}
Step "版本号 $version"

# ---------- 2. 同步 Cargo.toml ----------
$toml = [IO.File]::ReadAllText($cargoToml)
$pattern = '(?m)^version\s*=\s*"[^"]*"'
$matches = [regex]::Matches($toml, $pattern)
if ($matches.Count -ne 1) {
  Fail "Cargo.toml 里应当只有一处 version 行，实际找到 $($matches.Count) 处"
}
$oldVersion = ($matches[0].Value -split '"')[1]
if ($oldVersion -ne $version) {
  $toml = [regex]::Replace($toml, $pattern, "version = `"$version`"")
  [IO.File]::WriteAllText($cargoToml, $toml)
  Step "Cargo.toml 版本 $oldVersion -> $version"
} else {
  Step "Cargo.toml 已是 $version，不用改"
}

# ---------- 3. 测试 ----------
if ($SkipTests) {
  Step '跳过测试（--skip-tests）'
} else {
  Step '跑前端测试…'
  Push-Location $repo
  try {
    & npm test
    $testCode = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  if ($testCode -ne 0) { Fail "测试没通过（exit $testCode），已中止打包" }
  Ok '测试通过'
}

# ---------- 4. 打包 ----------
Step '开始打包（release + LTO，通常 2-4 分钟）…'
Push-Location $repo
try {
  & npm run tauri:build
  $buildCode = $LASTEXITCODE
} finally {
  Pop-Location
}
if ($buildCode -ne 0) { Fail "打包失败（exit $buildCode）" }

# ---------- 5. 找产物 ----------
$setupName = "mdynote_${version}_x64-setup.exe"
$setupPath = Join-Path $nsisDir $setupName
if (-not (Test-Path -LiteralPath $setupPath)) { Fail "打包成功但没找到 $setupName，检查 $nsisDir" }

$exePath = Join-Path $repo "apps\desktop\src-tauri\target\release\mdynote.exe"

# ---------- 6. 清旧包 ----------
$old = @(Get-ChildItem -LiteralPath $nsisDir -Filter 'mdynote_*_x64-setup.exe' |
  Where-Object { $_.FullName -ne $setupPath })
if ($old.Count -gt 0) {
  if ($KeepOld) {
    Step "保留旧包（--keep-old）：$($old.Name -join ', ')"
  } else {
    foreach ($item in $old) {
      Remove-Item -LiteralPath $item.FullName -Force
      Step "删除旧包 $($item.Name)"
    }
  }
}

# ---------- 7. 报告 ----------
$file = Get-Item -LiteralPath $setupPath
$hash = (Get-FileHash -LiteralPath $setupPath -Algorithm SHA256).Hash
$relPath = $setupPath.Replace($repo + '\', '') -replace '\\', '/'

Write-Host ''
Ok '打包完成'
Write-Host ''
Write-Host '  安装包：' -NoNewline; Write-Host $relPath -ForegroundColor Yellow
Write-Host ('  版本：  {0}' -f $version)
Write-Host ('  大小：  {0:N2} MiB（{1} 字节）' -f ($file.Length / 1MB), $file.Length)
Write-Host ('  SHA256：{0}' -f $hash)
if (Test-Path -LiteralPath $exePath) {
  $exeRel = $exePath.Replace($repo + '\', '') -replace '\\', '/'
  Write-Host ('  绿色版：{0}' -f $exeRel)
}
Write-Host ''

exit 0
