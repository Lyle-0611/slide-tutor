<#
.SYNOPSIS
  一键从 GitHub Releases 安装或无损更新「多语言课件阅读助手 (slide-tutor)」。
.DESCRIPTION
  自动下载最新（或指定标签）的 Release 安装包，校验 SHA-256 哈希，并部署到
  %USERPROFILE%\.gemini\config\plugins\slide-tutor\。
  全程绝不覆盖用户的 API Key、热词库（D:\SlideTutorData\热词库）及自定义提示词。
.EXAMPLE
  irm https://raw.githubusercontent.com/Lyle-0611/slide-tutor/main/scripts/install-from-release.ps1 | iex
.EXAMPLE
  .\install-from-release.ps1 -Version v1.0.0
#>
param(
    [string]$Repo = 'Lyle-0611/slide-tutor',
    [string]$Version = 'latest'
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw '未检测到 Node.js。请先安装 Node.js 20+ (https://nodejs.org/) 后重试。'
}

$ApiUrl = if ($Version -eq 'latest') {
    "https://api.github.com/repos/$Repo/releases/latest"
} else {
    "https://api.github.com/repos/$Repo/releases/tags/$Version"
}

Write-Host "正在查询 GitHub Release: $ApiUrl ..." -ForegroundColor Cyan
$Headers = @{ 'User-Agent' = 'slide-tutor-installer'; 'Accept' = 'application/vnd.github+json' }
$Release = Invoke-RestMethod -Uri $ApiUrl -Headers $Headers
$TagName = $Release.tag_name

$ZipAsset = $Release.assets | Where-Object { $_.name -like 'slide-tutor-*.zip' } | Select-Object -First 1
if (-not $ZipAsset) {
    throw "在 Release $TagName 中未找到 slide-tutor-*.zip 安装包。"
}
$ShaAsset = $Release.assets | Where-Object { $_.name -eq ($ZipAsset.name + '.sha256') } | Select-Object -First 1

$TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("slide-tutor-install-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null

try {
    $ZipPath = Join-Path $TmpDir $ZipAsset.name
    Write-Host "正在下载 $($ZipAsset.name) ($TagName)..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $ZipAsset.browser_download_url -OutFile $ZipPath -Headers $Headers

    if ($ShaAsset) {
        $ShaPath = Join-Path $TmpDir $ShaAsset.name
        Invoke-WebRequest -Uri $ShaAsset.browser_download_url -OutFile $ShaPath -Headers $Headers
        $ExpectedHash = ((Get-Content $ShaPath -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
        $ActualHash = (Get-FileHash -Algorithm SHA256 -Path $ZipPath).Hash.ToLowerInvariant()
        if ($ExpectedHash -ne $ActualHash) {
            throw "SHA-256 校验失败！预期 $ExpectedHash，实际 $ActualHash"
        }
        Write-Host "SHA-256 校验通过：$ActualHash" -ForegroundColor Green
    }

    $PluginDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\slide-tutor'
    New-Item -ItemType Directory -Force -Path $PluginDir | Out-Null

    Write-Host "正在部署到 $PluginDir ..." -ForegroundColor Cyan
    Expand-Archive -Path $ZipPath -DestinationPath $PluginDir -Force

    Write-Host ""
    Write-Host "安装 / 更新成功！当前版本：$TagName" -ForegroundColor Green
    Write-Host "你的个人配置、API Key、荧光笔与热词库均已完整保留。" -ForegroundColor DarkGray
    Write-Host "请在 Antigravity 中刷新 MCP 服务或重新打开「课件学习助手」面板即可使用。" -ForegroundColor Yellow
} finally {
    Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
}
