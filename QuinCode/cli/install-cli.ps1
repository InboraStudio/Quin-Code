#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Install QuinCode CLI to system PATH

.DESCRIPTION
    Adds the QuinCode CLI directory to the user's PATH environment variable,
    enabling the 'quin' command from any directory.
#>

param(
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

Write-Host "QuinCode CLI Installer" -ForegroundColor Cyan
Write-Host "=====================`n" -ForegroundColor Cyan

# Determine installation directory
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cliDir = $scriptDir

# Check if QuinCode.exe exists
$quincodeExe = Join-Path $scriptDir "..\QuinCode.exe"
if (-not (Test-Path $quincodeExe)) {
    # Check if we're in development
    $quincodeExe = Join-Path $scriptDir "..\..\release\win-unpacked\QuinCode.exe"
    if (Test-Path $quincodeExe) {
        $cliDir = Join-Path (Split-Path -Parent $quincodeExe) "cli"
    }
}

Write-Host "CLI Directory: $cliDir" -ForegroundColor Gray

if ($Uninstall) {
    Write-Host "`nUninstalling QuinCode CLI..." -ForegroundColor Yellow
    
    # Get current user PATH
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    
    if ($userPath -like "*$cliDir*") {
        # Remove from PATH
        $newPath = ($userPath -split ';' | Where-Object { $_ -ne $cliDir }) -join ';'
        [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
        
        Write-Host "REMOVE SUCCESS: Removed QuinCode CLI from PATH" -ForegroundColor Green
        Write-Host "`nPlease restart your terminal for changes to take effect." -ForegroundColor Yellow
    } else {
        Write-Host "QuinCode CLI is not in PATH" -ForegroundColor Yellow
    }
    
    exit 0
}

# Install
Write-Host "`nInstalling QuinCode CLI..." -ForegroundColor Green

# Get current user PATH
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")

# Check if already in PATH
if ($userPath -like "*$cliDir*") {
    Write-Host "SKIPPING: QuinCode CLI is already in PATH" -ForegroundColor Yellow
} else {
    # Add to PATH
    $newPath = if ($userPath) { "$userPath;$cliDir" } else { $cliDir }
    [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    
    Write-Host "SUCCESS: Added QuinCode CLI to PATH" -ForegroundColor Green
}

# Verify CLI scripts exist
$batFile = Join-Path $cliDir "quin.bat"
$ps1File = Join-Path $cliDir "quin.ps1"

if (Test-Path $batFile) {
    Write-Host "FOUND: quin.bat" -ForegroundColor Green
} else {
    Write-Host "MISSING: quin.bat" -ForegroundColor Red
}

if (Test-Path $ps1File) {
    Write-Host "FOUND: quin.ps1" -ForegroundColor Green
} else {
    Write-Host "MISSING: quin.ps1" -ForegroundColor Red
}

Write-Host "`n" -NoNewline
Write-Host "Installation complete!" -ForegroundColor Green
Write-Host "`nPlease restart your terminal or run:" -ForegroundColor Yellow
Write-Host '$env:Path = [Environment]::GetEnvironmentVariable("Path","User")' -ForegroundColor Cyan
Write-Host "`nThen test with:" -ForegroundColor Yellow
Write-Host "  quin --version" -ForegroundColor Cyan
Write-Host "  quin ." -ForegroundColor Cyan
