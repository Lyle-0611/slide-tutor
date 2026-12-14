param(
    [Parameter(Mandatory = $true)]
    [string]$InputPath,

    [Parameter(Mandatory = $true)]
    [string]$OutputPdfPath
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Write-ResultJson($obj) {
    $json = $obj | ConvertTo-Json -Compress -Depth 4
    [Console]::Out.WriteLine($json)
}

if (-not (Test-Path -LiteralPath $InputPath)) {
    Write-ResultJson @{ ok = $false; error = "Input file not found: $InputPath" }
    exit 1
}

$resolvedInput = (Resolve-Path -LiteralPath $InputPath).Path
$outDir = Split-Path -Parent $OutputPdfPath
if (-not (Test-Path -LiteralPath $outDir)) {
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}

# Copy source file to an isolated temp path so user's original file is never locked
$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("slide-tutor-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
$ext = [System.IO.Path]::GetExtension($resolvedInput)
$tempInput = Join-Path $tempDir ("source" + $ext)
$tempPdf = Join-Path $tempDir "output.pdf"

try {
    Copy-Item -LiteralPath $resolvedInput -Destination $tempInput -Force

    # Helper: convert via COM ProgId without ever quitting a pre-existing user instance
    function Try-ComConvert([string]$ProgId, [string]$ConverterTag, [string]$ProcessName) {
        $hadExistingProcess = $false
        if ($ProcessName) {
            $hadExistingProcess = @(Get-Process -Name $ProcessName -ErrorAction SilentlyContinue).Count -gt 0
        }

        $app = $null
        $pres = $null
        try {
            $app = New-Object -ComObject $ProgId
            # Try setting silent/no-alert flags defensively (WPS & Office differ slightly)
            try { $app.DisplayAlerts = 1 } catch {}

            # Presentations.Open(FileName, ReadOnly, Untitled, WithWindow)
            # msoTrue = -1, msoFalse = 0
            $pres = $app.Presentations.Open($tempInput, -1, 0, 0)

            # ExportAsFixedFormat(Path, FixedFormatType=2 [ppFixedFormatTypePDF])
            # Fallback to SaveAs(..., 32 [ppSaveAsPDF]) for older WPS builds
            try {
                $pres.ExportAsFixedFormat($tempPdf, 2)
            } catch {
                $pres.SaveAs($tempPdf, 32)
            }

            if ((Test-Path -LiteralPath $tempPdf) -and ((Get-Item -LiteralPath $tempPdf).Length -gt 100)) {
                Copy-Item -LiteralPath $tempPdf -Destination $OutputPdfPath -Force
                return @{ ok = $true; converter = $ConverterTag }
            }
            return @{ ok = $false; error = "$ProgId produced empty or missing PDF." }
        } catch {
            return @{ ok = $false; error = "$ProgId failed: $($_.Exception.Message)" }
        } finally {
            if ($null -ne $pres) {
                try { $pres.Close() } catch {}
                try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pres) | Out-Null } catch {}
            }
            if ($null -ne $app) {
                # CRITICAL: Never quit if the user already had WPS/PowerPoint running!
                if (-not $hadExistingProcess) {
                    try { $app.Quit() } catch {}
                }
                try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null } catch {}
            }
            [GC]::Collect()
            [GC]::WaitForPendingFinalizers()
        }
    }

    $errors = @()

    # 1. WPS Presentation (standard Windows ProgIds)
    foreach ($wpsProgId in @('kwpp.Application', 'KWPP.Application', 'wpp.Application')) {
        $r = Try-ComConvert -ProgId $wpsProgId -ConverterTag 'wps-com' -ProcessName 'wpp'
        if ($r.ok) {
            Write-ResultJson $r
            exit 0
        }
        $errors += $r.error
    }

    # 2. Microsoft PowerPoint COM
    $rPpt = Try-ComConvert -ProgId 'PowerPoint.Application' -ConverterTag 'powerpoint-com' -ProcessName 'POWERPNT'
    if ($rPpt.ok) {
        Write-ResultJson $rPpt
        exit 0
    }
    $errors += $rPpt.error

    # 3. LibreOffice headless fallback
    $sofficeCmd = Get-Command soffice -ErrorAction SilentlyContinue
    $sofficePaths = @()
    if ($sofficeCmd) { $sofficePaths += $sofficeCmd.Source }
    $sofficePaths += @(
        'C:\Program Files\LibreOffice\program\soffice.exe',
        'C:\Program Files (x86)\LibreOffice\program\soffice.exe'
    )
    $sofficeExe = $sofficePaths | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1

    if ($sofficeExe) {
        $proc = Start-Process -FilePath $sofficeExe -ArgumentList @('--headless', '--convert-to', 'pdf', '--outdir', $tempDir, $tempInput) -Wait -PassThru -WindowStyle Hidden
        $loOut = Join-Path $tempDir 'source.pdf'
        if ($proc.ExitCode -eq 0 -and (Test-Path -LiteralPath $loOut)) {
            Copy-Item -LiteralPath $loOut -Destination $OutputPdfPath -Force
            Write-ResultJson @{ ok = $true; converter = 'libreoffice' }
            exit 0
        }
        $errors += "LibreOffice failed with exit code $($proc.ExitCode)"
    } else {
        $errors += 'LibreOffice (soffice) not found'
    }

    Write-ResultJson @{
        ok = $false
        error = "No working PPT-to-PDF converter found (tried WPS COM, PowerPoint COM, LibreOffice). Details: " + ($errors -join ' | ')
    }
    exit 1
} finally {
    if (Test-Path -LiteralPath $tempDir) {
        Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
