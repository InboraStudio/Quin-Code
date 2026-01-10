#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Uninstall all QuinCode CLI and Windows integrations

.DESCRIPTION
    Removes QuinCode from PATH, context menus, file associations, and protocol handlers.

.EXAMPLE
    .\uninstall-cli.ps1
    Removes all QuinCode Windows integrations
#>

$ErrorActionPreference = "Continue"

Write-Host "QuinCode Complete Uninstaller" -ForegroundColor Cyan
Write-Host "=============================`n" -ForegroundColor Cyan

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# 1. Remove from PATH
Write-Host "[1/4] Removing from PATH..." -ForegroundColor Yellow
& "$scriptDir\install-cli.ps1" -Uninstall

Write-Host ""

# 2. Remove context menu
Write-Host "[2/4] Removing context menu entries..." -ForegroundColor Yellow
& "$scriptDir\register-context-menu.ps1" -Uninstall

Write-Host ""

# 3. Remove file associations
Write-Host "[3/4] Removing file associations..." -ForegroundColor Yellow
& "$scriptDir\register-file-associations.ps1" -Uninstall

Write-Host ""

# 4. Remove protocol handler
Write-Host "[4/4] Removing protocol handler..." -ForegroundColor Yellow
& "$scriptDir\register-protocol.ps1" -Uninstall

Write-Host ""
Write-Host "=============================`n" -ForegroundColor Cyan
Write-Host "QuinCode CLI uninstallation complete!" -ForegroundColor Green
Write-Host "`nNote: QuinCode application itself has not been removed." -ForegroundColor Gray
Write-Host "To reinstall CLI features, run the individual registration scripts or the installer." -ForegroundColor Gray
