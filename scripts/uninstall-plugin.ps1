<#
.SYNOPSIS
  卸载「多语言课件阅读助手 (slide-tutor)」插件程序，默认完整保留用户热词库与个人配置。
.PARAMETER PurgeData
  可选：同时删除插件内部数据目录（仍不会删除课程原文件夹与 D:\SlideTutorData\热词库）。
#>
param(
    [switch]$PurgeData
)

$ErrorActionPreference = 'Stop'

$PluginDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\slide-tutor'
if (Test-Path $PluginDir) {
    Remove-Item -Recurse -Force $PluginDir
    Write-Host "已卸载插件目录：$PluginDir" -ForegroundColor Green
} else {
    Write-Host "插件目录不存在，无需卸载：$PluginDir" -ForegroundColor Yellow
}

if ($PurgeData) {
    $DataDirs = @(
        (Join-Path $env:USERPROFILE '.gemini\antigravity\plugin_data\slide-tutor'),
        (Join-Path $env:USERPROFILE '.gemini\config\plugin-data\slide-tutor')
    )
    foreach ($d in $DataDirs) {
        if (Test-Path $d) {
            Remove-Item -Recurse -Force $d
            Write-Host "已清理插件内部配置目录：$d" -ForegroundColor DarkYellow
        }
    }
}

Write-Host "说明：你的课件原文件及 D:\SlideTutorData\热词库 中的 Markdown 词库均已安全保留。" -ForegroundColor Cyan
