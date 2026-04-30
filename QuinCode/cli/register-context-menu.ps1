#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Register QuinCode in Windows Explorer context menu

.DESCRIPTION
    Adds "Open with QuinCode" to the right-click context menu for files and folders.
    Creates registry entries under HKEY_CURRENT_USER (no admin required).

.PARAMETER Uninstall
    Remove context menu entries

.EXAMPLE
    .\register-context-menu.ps1
    Registers context menu entries

.EXAMPLE
    .\register-context-menu.ps1 -Uninstall
    Removes context menu entries
#>

param(
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

Write-Host "QuinCode Context Menu Registration" -ForegroundColor Cyan
Write-Host "===================================`n" -ForegroundColor Cyan

# Find QuinCode executable
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$quincodeExe = Join-Path $scriptDir "..\QuinCode.exe"

if (-not (Test-Path $quincodeExe)) {
    $quincodeExe = Join-Path $scriptDir "..\..\release\win-unpacked\QuinCode.exe"
}

if (-not (Test-Path $quincodeExe) -and -not $Uninstall) {
    Write-Host "Error: QuinCode.exe not found at:" -ForegroundColor Red
    Write-Host "  $quincodeExe" -ForegroundColor Red
    exit 1
}

$quincodeExe = (Resolve-Path $quincodeExe -ErrorAction SilentlyContinue).Path
$iconPath = $quincodeExe

# Registry paths
$regPaths = @{
    # For files
    "File" = "HKCU:\Software\Classes\*\shell\QuinCode"
    # For folders (right-click on folder)
    "Folder" = "HKCU:\Software\Classes\Directory\shell\QuinCode"
    # For directory background (right-click in empty space)
    "Background" = "HKCU:\Software\Classes\Directory\Background\shell\QuinCode"
}

if ($Uninstall) {
    Write-Host "Removing context menu entries...`n" -ForegroundColor Yellow
    
    foreach ($entry in $regPaths.GetEnumerator()) {
        $path = $entry.Value
        if (Test-Path $path) {
            Remove-Item -Path $path -Recurse -Force
            Write-Host "✓ Removed $($entry.Key) context menu" -ForegroundColor Green
        } else {
            Write-Host "○ $($entry.Key) context menu not found" -ForegroundColor Gray
        }
    }
    
    Write-Host "`nContext menu entries removed successfully!" -ForegroundColor Green
    exit 0
}

# Install
Write-Host "Installing context menu entries...`n" -ForegroundColor Green

# Register for files
$filePath = $regPaths["File"]
if (-not (Test-Path $filePath)) {
    New-Item -Path $filePath -Force | Out-Null
}
Set-ItemProperty -Path $filePath -Name "(Default)" -Value "Open with QuinCode"
Set-ItemProperty -Path $filePath -Name "Icon" -Value "`"$iconPath`""

$fileCommandPath = "$filePath\command"
if (-not (Test-Path $fileCommandPath)) {
    New-Item -Path $fileCommandPath -Force | Out-Null
}
Set-ItemProperty -Path $fileCommandPath -Name "(Default)" -Value "`"$quincodeExe`" --file=`"%1`""

Write-Host "✓ Registered file context menu" -ForegroundColor Green

# Register for folders
$folderPath = $regPaths["Folder"]
if (-not (Test-Path $folderPath)) {
    New-Item -Path $folderPath -Force | Out-Null
}
Set-ItemProperty -Path $folderPath -Name "(Default)" -Value "Open Folder in QuinCode"
Set-ItemProperty -Path $folderPath -Name "Icon" -Value "`"$iconPath`""

$folderCommandPath = "$folderPath\command"
if (-not (Test-Path $folderCommandPath)) {
    New-Item -Path $folderCommandPath -Force | Out-Null
}
Set-ItemProperty -Path $folderCommandPath -Name "(Default)" -Value "`"$quincodeExe`" --folder=`"%1`""

Write-Host "✓ Registered folder context menu" -ForegroundColor Green

# Register for directory background
$bgPath = $regPaths["Background"]
if (-not (Test-Path $bgPath)) {
    New-Item -Path $bgPath -Force | Out-Null
}
Set-ItemProperty -Path $bgPath -Name "(Default)" -Value "Open Folder in QuinCode"
Set-ItemProperty -Path $bgPath -Name "Icon" -Value "`"$iconPath`""

$bgCommandPath = "$bgPath\command"
if (-not (Test-Path $bgCommandPath)) {
    New-Item -Path $bgCommandPath -Force | Out-Null
}
Set-ItemProperty -Path $bgCommandPath -Name "(Default)" -Value "`"$quincodeExe`" --folder=`"%V`""

Write-Host "✓ Registered directory background context menu" -ForegroundColor Green

Write-Host "`nContext menu registration complete!" -ForegroundColor Green
Write-Host "`nYou can now right-click files and folders to open them in QuinCode." -ForegroundColor Cyan
