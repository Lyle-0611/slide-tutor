$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$PluginDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\slide-tutor'
$DistDir = Join-Path $PluginDir 'dist'
$ScriptsDir = Join-Path $PluginDir 'scripts'
$RulesDir = Join-Path $PluginDir 'rules'
$DefaultsPromptsDir = Join-Path $PluginDir 'defaults\prompts'

New-Item -ItemType Directory -Force -Path $PluginDir, $DistDir, $ScriptsDir, $RulesDir, $DefaultsPromptsDir | Out-Null

# Copy compiled server, pdfjs runtime, and single-file MCP App HTML
Copy-Item -Force (Join-Path $ProjectRoot 'dist\server.mjs') (Join-Path $DistDir 'server.mjs')
Copy-Item -Force (Join-Path $ProjectRoot 'dist\app.html') (Join-Path $DistDir 'app.html')
$PdfjsSrc = Join-Path $ProjectRoot 'dist\pdfjs'
if (Test-Path $PdfjsSrc) {
    $PdfjsDst = Join-Path $DistDir 'pdfjs'
    New-Item -ItemType Directory -Force -Path $PdfjsDst | Out-Null
    Copy-Item -Force -Path (Join-Path $PdfjsSrc '*') -Destination $PdfjsDst
}

# Copy Windows helper scripts
foreach ($scriptName in @('convert-ppt.ps1', 'pick-folder.ps1')) {
    $ScriptSrc = Join-Path $ProjectRoot (Join-Path 'scripts' $scriptName)
    if (Test-Path $ScriptSrc) {
        Copy-Item -Force $ScriptSrc (Join-Path $ScriptsDir $scriptName)
    }
}

# Copy default rules & prompt templates (never overwrites user's ${PLUGIN_DATA} or D:\SlideTutorData)
$DefaultRules = Join-Path $ProjectRoot 'defaults\rules\AGENTS.md'
if (Test-Path $DefaultRules) {
    Copy-Item -Force $DefaultRules (Join-Path $RulesDir 'AGENTS.md')
}

$DefaultPromptsSrc = Join-Path $ProjectRoot 'defaults\prompts'
if (Test-Path $DefaultPromptsSrc) {
    Copy-Item -Force -Path (Join-Path $DefaultPromptsSrc '*') -Destination $DefaultsPromptsDir
}

# Copy plugin manifests & VERSION from single source of truth
Copy-Item -Force (Join-Path $ProjectRoot 'plugin\plugin.json') (Join-Path $PluginDir 'plugin.json')
Copy-Item -Force (Join-Path $ProjectRoot 'plugin\mcp_config.json') (Join-Path $PluginDir 'mcp_config.json')
$VersionFile = Join-Path $ProjectRoot 'VERSION'
if (Test-Path $VersionFile) {
    Copy-Item -Force $VersionFile (Join-Path $PluginDir 'VERSION')
}

Write-Host "Deployed slide-tutor plugin to: $PluginDir"
