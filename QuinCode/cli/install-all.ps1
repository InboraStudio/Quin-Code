#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Complete QuinCode CLI and Windows Integration Installer

.DESCRIPTION
    Installs all QuinCode CLI features and Windows integrations:
    - Adds 'quin' command to PATH
    - Registers context menus for files and folders
    - Registers file type associations
    - Registers quincode:// protocol handler

.PARAMETER SkipPath
    Skip adding to PATH (CLI will be unavailable from command line)

.PARAMETER SkipContextMenu
    Skip context menu registration

.PARAMETER SkipFileAssociations
    Skip file association registration

.PARAMETER SkipProtocol
    Skip protocol handler registration

.EXAMPLE
    .\install-all.ps1
    Full installation with all features

.EXAMPLE
    .\install-all.ps1 -SkipContextMenu
    Install everything except context menus
#>

param(
    [switch]$SkipPath,
    [switch]$SkipContextMenu,
    [switch]$SkipFileAssociations,
    [switch]$SkipProtocol
)

$ErrorActionPreference = "Continue"

Write-Host ""
Write-Host "╔════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║   QuinCode Complete Installer          ║" -ForegroundColor Cyan
Write-Host "╚════════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$success = 0
$total = 4

# 1. Install CLI to PATH
if (-not $SkipPath) {
    Write-Host "[1/4] Installing QuinCode CLI to PATH..." -ForegroundColor Yellow
    try {
        & "$scriptDir\install-cli.ps1"
        $success++
        Write-Host ""
    } catch {
        Write-Host "✗ Failed: $_" -ForegroundColor Red
        Write-Host ""
    }
} else {
    Write-Host "[1/4] Skipping PATH installation" -ForegroundColor Gray
    Write-Host ""
}

# 2. Register context menus
if (-not $SkipContextMenu) {
    Write-Host "[2/4] Registering context menus..." -ForegroundColor Yellow
    try {
        & "$scriptDir\register-context-menu.ps1"
        $success++
        Write-Host ""
    } catch {
        Write-Host "✗ Failed: $_" -ForegroundColor Red
        Write-Host ""
    }
} else {
    Write-Host "[2/4] Skipping context menu registration" -ForegroundColor Gray
    Write-Host ""
}

# 3. Register file associations
if (-not $SkipFileAssociations) {
    Write-Host "[3/4] Registering file associations..." -ForegroundColor Yellow
    try {
        & "$scriptDir\register-file-associations.ps1"
        $success++
        Write-Host ""
    } catch {
        Write-Host "✗ Failed: $_" -ForegroundColor Red
        Write-Host ""
    }
} else {
    Write-Host "[3/4] Skipping file association registration" -ForegroundColor Gray
    Write-Host ""
}

# 4. Register protocol handler
if (-not $SkipProtocol) {
    Write-Host "[4/4] Registering protocol handler..." -ForegroundColor Yellow
    try {
        & "$scriptDir\register-protocol.ps1"
        $success++
        Write-Host ""
    } catch {
        Write-Host "✗ Failed: $_" -ForegroundColor Red
        Write-Host ""
    }
} else {
    Write-Host "[4/4] Skipping protocol handler registration" -ForegroundColor Gray
    Write-Host ""
}

# Summary
Write-Host "╔════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║       Installation Complete!           ║" -ForegroundColor Cyan
Write-Host "╚════════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""
Write-Host "Installed $success of $total features successfully." -ForegroundColor Green
Write-Host ""
Write-Host "QuinCode is now integrated with Windows!" -ForegroundColor Cyan
Write-Host ""
Write-Host "Try these commands:" -ForegroundColor Yellow
Write-Host "  quin --version                 Check CLI version" -ForegroundColor Gray
Write-Host "  quin .                         Open current directory" -ForegroundColor Gray
Write-Host "  Right-click file/folder        'Open with QuinCode' in context menu" -ForegroundColor Gray
Write-Host "  quincode://open?path=C:\test   Protocol URL support" -ForegroundColor Gray
Write-Host ""
Write-Host "For more information, see CLI_GUIDE.md" -ForegroundColor Gray
Write-Host ""
