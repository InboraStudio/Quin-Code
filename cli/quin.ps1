#!/usr/bin/env pwsh
<#
.SYNOPSIS
    QuinCode CLI Launcher - PowerShell Edition

.DESCRIPTION
    Launch QuinCode IDE from the command line with support for files and folders.

.PARAMETER Path
    Path to file or folder to open

.PARAMETER NewWindow
    Open in a new window

.PARAMETER Version
    Show version information

.EXAMPLE
    quin .
    Opens current directory in QuinCode

.EXAMPLE
    quin file.js
    Opens file.js in QuinCode

.EXAMPLE
    quin -NewWindow C:\project
    Opens C:\project in a new QuinCode window
#>

param(
    [Parameter(Position = 0)]
    [string]$Path,
    
    [Alias('n')]
    [switch]$NewWindow,
    
    [Alias('v')]
    [switch]$Version,
    
    [Alias('h')]
    [switch]$Help
)

# Show help
if ($Help) {
    Get-Help $MyInvocation.MyCommand.Path -Detailed
    exit 0
}

# Show version
if ($Version) {
    Write-Host "QuinCode CLI version 1.2.4" -ForegroundColor Cyan
    exit 0
}

# Find QuinCode executable
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$quincodeExe = Join-Path $scriptDir "..\QuinCode.exe"

if (-not (Test-Path $quincodeExe)) {
    # Try development/release location
    $quincodeExe = Join-Path $scriptDir "..\release\win-unpacked\QuinCode.exe"
}

if (-not (Test-Path $quincodeExe)) {
    Write-Host "Error: QuinCode executable not found." -ForegroundColor Red
    Write-Host "Please ensure QuinCode is properly installed." -ForegroundColor Yellow
    exit 1
}

# Build arguments
$args = @()

if ($NewWindow) {
    $args += "--new-window"
}

# Handle path
if ([string]::IsNullOrEmpty($Path)) {
    # No path specified, use current directory
    $targetPath = Get-Location
    $args += "--folder=`"$targetPath`""
} else {
    # Resolve path
    try {
        if (Test-Path $Path) {
            $resolvedPath = Resolve-Path $Path -ErrorAction Stop
            
            # Check if it's a directory or file
            if (Test-Path $resolvedPath -PathType Container) {
                $args += "--folder=`"$resolvedPath`""
            } else {
                $args += "--file=`"$resolvedPath`""
            }
        } else {
            # Path doesn't exist, let Electron handle it
            Write-Warning "Path does not exist: $Path"
            $args += "--file=`"$Path`""
        }
    } catch {
        Write-Host "Error resolving path: $_" -ForegroundColor Red
        exit 1
    }
}

# Launch QuinCode
try {
    Write-Verbose "Launching: $quincodeExe $($args -join ' ')"
    Start-Process -FilePath $quincodeExe -ArgumentList $args -ErrorAction Stop
    exit 0
} catch {
    Write-Host "Error launching QuinCode: $_" -ForegroundColor Red
    exit 1
}
