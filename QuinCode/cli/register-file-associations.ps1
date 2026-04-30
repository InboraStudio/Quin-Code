#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Register QuinCode file type associations

.DESCRIPTION
    Registers QuinCode as an available editor for common code file types.
    Does not force QuinCode as default - users can choose via "Open With" menu.

.PARAMETER Uninstall
    Remove file associations

.EXAMPLE
    .\register-file-associations.ps1
    Registers file associations

.EXAMPLE
    .\register-file-associations.ps1 -Uninstall
    Removes file associations
#>

param(
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

Write-Host "QuinCode File Association Registration" -ForegroundColor Cyan
Write-Host "======================================`n" -ForegroundColor Cyan

# Find QuinCode executable
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$quincodeExe = Join-Path $scriptDir "..\QuinCode.exe"

if (-not (Test-Path $quincodeExe)) {
    $quincodeExe = Join-Path $scriptDir "..\..\release\win-unpacked\QuinCode.exe"
}

if (-not (Test-Path $quincodeExe) -and -not $Uninstall) {
    Write-Host "Error: QuinCode.exe not found" -ForegroundColor Red
    exit 1
}

$quincodeExe = (Resolve-Path $quincodeExe -ErrorAction SilentlyContinue).Path
$iconPath = $quincodeExe

# File extensions to register
$extensions = @(
    # Code files
    ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs",
    ".py", ".pyw",
    ".java",
    ".cpp", ".c", ".h", ".hpp", ".cc", ".cxx",
    ".cs",
    ".go",
    ".rs",
    ".php",
    ".rb",
    ".swift",
    ".kt", ".kts",
    ".scala",
    ".r",
    ".dart",
    
    # Web files
    ".html", ".htm",
    ".css", ".scss", ".sass", ".less",
    ".vue",
    ".svelte",
    
    # Config files
    ".json", ".jsonc",
    ".yaml", ".yml",
    ".xml",
    ".toml",
    ".ini",
    ".env",
    ".config",
    
    # Documents
    ".md", ".markdown",
    ".txt",
    ".log",
    
    # Shell scripts
    ".sh", ".bash", ".zsh",
    ".ps1", ".psm1",
    ".bat", ".cmd"
)

$progId = "QuinCode.File"
$progIdPath = "HKCU:\Software\Classes\$progId"

if ($Uninstall) {
    Write-Host "Removing file associations...`n" -ForegroundColor Yellow
    
    # Remove ProgID
    if (Test-Path $progIdPath) {
        Remove-Item -Path $progIdPath -Recurse -Force
        Write-Host "✓ Removed ProgID: $progId" -ForegroundColor Green
    }
    
    # Remove from OpenWithProgids
    $count = 0
    foreach ($ext in $extensions) {
        $openWithPath = "HKCU:\Software\Classes\$ext\OpenWithProgids"
        if (Test-Path $openWithPath) {
            try {
                Remove-ItemProperty -Path $openWithPath -Name $progId -ErrorAction SilentlyContinue
                $count++
            } catch {
                # Ignore if property doesn't exist
            }
        }
    }
    
    Write-Host "✓ Removed from $count file extension(s)" -ForegroundColor Green
    Write-Host "`nFile associations removed successfully!" -ForegroundColor Green
    exit 0
}

# Install
Write-Host "Registering file associations...`n" -ForegroundColor Green

# Create ProgID
if (-not (Test-Path $progIdPath)) {
    New-Item -Path $progIdPath -Force | Out-Null
}
Set-ItemProperty -Path $progIdPath -Name "(Default)" -Value "QuinCode File"
Set-ItemProperty -Path $progIdPath -Name "FriendlyTypeName" -Value "QuinCode File"

# Set default icon
$iconKeyPath = "$progIdPath\DefaultIcon"
if (-not (Test-Path $iconKeyPath)) {
    New-Item -Path $iconKeyPath -Force | Out-Null
}
Set-ItemProperty -Path $iconKeyPath -Name "(Default)" -Value "`"$iconPath`",0"

# Set open command
$commandPath = "$progIdPath\shell\open\command"
if (-not (Test-Path $commandPath)) {
    New-Item -Path $commandPath -Force | Out-Null
}
Set-ItemProperty -Path $commandPath -Name "(Default)" -Value "`"$quincodeExe`" --file=`"%1`""

Write-Host "✓ Created ProgID: $progId" -ForegroundColor Green

# Register with each extension
$count = 0
foreach ($ext in $extensions) {
    $openWithPath = "HKCU:\Software\Classes\$ext\OpenWithProgids"
    
    if (-not (Test-Path $openWithPath)) {
        New-Item -Path $openWithPath -Force | Out-Null
    }
    
    # Add to OpenWithProgids (doesn't override default)
    Set-ItemProperty -Path $openWithPath -Name $progId -Value ([byte[]]@()) -Type Binary
    $count++
}

Write-Host "✓ Registered with $count file extension(s)" -ForegroundColor Green

Write-Host "`nFile association registration complete!" -ForegroundColor Green
Write-Host "`nQuinCode is now available in the 'Open With' menu for code files." -ForegroundColor Cyan
Write-Host "To set as default, right-click a file → 'Open with' → 'Choose another app' → Select QuinCode and check 'Always use this app'." -ForegroundColor Gray
