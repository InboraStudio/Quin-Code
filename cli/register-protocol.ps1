#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Register quincode:// URL protocol handler

.DESCRIPTION
    Registers the quincode:// protocol to enable opening files/folders from browsers
    and other applications using URLs like: quincode://open?path=C:\project

.PARAMETER Uninstall
    Remove protocol handler registration

.EXAMPLE
    .\register-protocol.ps1
    Registers protocol handler

.EXAMPLE
    .\register-protocol.ps1 -Uninstall
    Removes protocol handler

.NOTES
    Supported URL formats:
    - quincode://open?path=C:\project
    - quincode://file?path=C:\test.js
    - quincode://file?path=C:\test.js&line=42
    - quincode://folder?path=C:\workspace
#>

param(
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

Write-Host "QuinCode Protocol Handler Registration" -ForegroundColor Cyan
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

$protocolName = "quincode"
$protocolPath = "HKCU:\Software\Classes\$protocolName"

if ($Uninstall) {
    Write-Host "Removing protocol handler...`n" -ForegroundColor Yellow
    
    if (Test-Path $protocolPath) {
        Remove-Item -Path $protocolPath -Recurse -Force
        Write-Host "✓ Removed $protocolName:// protocol handler" -ForegroundColor Green
    } else {
        Write-Host "○ Protocol handler not found" -ForegroundColor Gray
    }
    
    Write-Host "`nProtocol handler removed successfully!" -ForegroundColor Green
    exit 0
}

# Install
Write-Host "Registering protocol handler...`n" -ForegroundColor Green

# Create protocol key
if (-not (Test-Path $protocolPath)) {
    New-Item -Path $protocolPath -Force | Out-Null
}

Set-ItemProperty -Path $protocolPath -Name "(Default)" -Value "URL:QuinCode Protocol"
Set-ItemProperty -Path $protocolPath -Name "URL Protocol" -Value ""

# Set icon
$iconKeyPath = "$protocolPath\DefaultIcon"
if (-not (Test-Path $iconKeyPath)) {
    New-Item -Path $iconKeyPath -Force | Out-Null
}
Set-ItemProperty -Path $iconKeyPath -Name "(Default)" -Value "`"$iconPath`",0"

# Set command
$commandPath = "$protocolPath\shell\open\command"
if (-not (Test-Path $commandPath)) {
    New-Item -Path $commandPath -Force | Out-Null
}
Set-ItemProperty -Path $commandPath -Name "(Default)" -Value "`"$quincodeExe`" --protocol-url=`"%1`""

Write-Host "✓ Registered $protocolName:// protocol handler" -ForegroundColor Green

Write-Host "`nProtocol handler registration complete!" -ForegroundColor Green
Write-Host "`nYou can now use URLs like:" -ForegroundColor Cyan
Write-Host "  quincode://open?path=C:\Projects\MyApp" -ForegroundColor Gray
Write-Host "  quincode://file?path=C:\test.js&line=42" -ForegroundColor Gray
Write-Host "  quincode://folder?path=C:\workspace" -ForegroundColor Gray
Write-Host "`nTest from browser or command line:" -ForegroundColor Yellow
Write-Host '  start "quincode://open?path=' + (Get-Location) + '"' -ForegroundColor Cyan
