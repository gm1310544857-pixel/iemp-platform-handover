param(
    [string]$PackagingProject,
    [string]$BuildDirectory,
    [string]$OutputFile,
    [string]$SeedDatabase,
    [switch]$SkipFrontendBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
if (-not $PackagingProject) {
    $PackagingProject = Join-Path (Split-Path -Parent $root) '包装方案设计\fuel-tank-shell-web'
    if (-not (Test-Path -LiteralPath (Join-Path $PackagingProject 'package.json'))) {
        $PackagingProject = Join-Path $root 'packaging-frontend'
    }
}
if (-not $SeedDatabase) {
    $SeedDatabase = Join-Path $root 'data\standard_time.db'
}
$SeedDatabase = [IO.Path]::GetFullPath($SeedDatabase)
if (-not (Test-Path -LiteralPath $SeedDatabase)) {
    throw "Seed database not found: $SeedDatabase"
}
if (-not $BuildDirectory) { $BuildDirectory = Join-Path $root '.artifacts\windows-server' }
$BuildDirectory = [IO.Path]::GetFullPath($BuildDirectory)
if (-not $OutputFile) { $OutputFile = Join-Path $BuildDirectory 'IEMP-Windows-Server-x64-Setup.exe' }
$OutputFile = [IO.Path]::GetFullPath($OutputFile)
$tools = Join-Path $BuildDirectory 'tools'
$stage = Join-Path $BuildDirectory ("payload-" + [Guid]::NewGuid().ToString('N'))
$python = Join-Path $root '.venv\Scripts\python.exe'

function Invoke-Checked([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Executable exited with code $LASTEXITCODE." }
}

function Get-VerifiedFile([string]$Name, [string]$Url, [string]$Sha256) {
    $path = Join-Path $tools $Name
    if (-not (Test-Path -LiteralPath $path)) {
        $download = "$path.download"
        Invoke-Checked 'curl.exe' @('-fLsS', '--retry', '2', '--max-time', '120', $Url, '-o', $download)
        if ((Get-FileHash -LiteralPath $download).Hash -ne $Sha256) { throw "Bad checksum for $Url" }
        Move-Item -LiteralPath $download -Destination $path
    }
    if ((Get-FileHash -LiteralPath $path).Hash -ne $Sha256) { throw "Bad checksum for $path" }
    return $path
}

function Copy-PayloadDirectory([string]$Source, [string]$Destination) {
    robocopy.exe $Source $Destination /E /XD __pycache__ /XF *.pyc *.pyo /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) { throw "Cannot copy $Source" }
}

New-Item -ItemType Directory -Path $tools, $stage, (Split-Path -Parent $OutputFile) -Force | Out-Null
$pythonZip = Get-VerifiedFile 'python.zip' 'https://www.python.org/ftp/python/3.13.17/python-3.13.17-embed-amd64.zip' '9E35319BFFEDAB8B36AD44D8F377CB4F1733BCEC257A0B6D04D94F01486DDB38'
$nsisZip = Get-VerifiedFile 'nsis.zip' 'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.12/nsis-3.12.zip' '56581F90DB321581C5381193D796FFFCF2D24B2F8FED2160A6C6A3BAA67F2C4F'
$winSW = Get-VerifiedFile 'WinSW.NET4.exe' 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW.NET4.exe' '923111C7142B3DC783A3C722B19B8A21BCB78222D7A136AC33F0CA8A29F4CB66'
$redist = Join-Path $tools 'vc_redist.x64.exe'
if (-not (Test-Path -LiteralPath $redist)) {
    Invoke-Checked 'curl.exe' @('-fLsS', '--retry', '2', '--max-time', '120', 'https://aka.ms/vc14/vc_redist.x64.exe', '-o', $redist)
}
$signature = Get-AuthenticodeSignature -LiteralPath $redist
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') {
    throw 'The Visual C++ redistributable does not have a valid Microsoft signature.'
}
$redistVersion = [version](Get-Item -LiteralPath $redist).VersionInfo.ProductVersion
if ($redistVersion.Major -ne 14) { throw "Unsupported Visual C++ runtime version: $redistVersion" }
$redistBuild = $redistVersion.Minor * 100000 + $redistVersion.Build

$license = Join-Path $tools 'WinSW-LICENSE.txt'
if (-not (Test-Path -LiteralPath $license)) {
    Invoke-Checked 'curl.exe' @('-fLsS', '--max-time', '60', 'https://raw.githubusercontent.com/winsw/winsw/v2.12.0/LICENSE.txt', '-o', $license)
}
$compiler = Join-Path $tools 'nsis\nsis-3.12\makensis.exe'
Expand-Archive -LiteralPath $nsisZip -DestinationPath (Join-Path $tools 'nsis') -Force
Expand-Archive -LiteralPath $pythonZip -DestinationPath (Join-Path $stage 'python') -Force
Set-Content -LiteralPath (Join-Path $stage 'python\python313._pth') -Encoding ascii -Value @(
    'python313.zip', '.', '..\backend', 'Lib\site-packages', 'import site'
)
if (-not $SkipFrontendBuild) {
    $env:IEMP_PACKAGING_DIR = [IO.Path]::GetFullPath($PackagingProject)
    Invoke-Checked 'npm.cmd' @('--prefix', (Join-Path $root 'frontend'), 'run', 'build:platform')
}
$wheels = Join-Path $BuildDirectory 'wheels'
if (-not (Test-Path -LiteralPath (Join-Path $wheels 'ortools'))) {
    Invoke-Checked $python @('-m', 'pip', 'install', '--only-binary=:all:', '--target', $wheels,
        '--platform', 'win_amd64', '--python-version', '3.13', '--implementation', 'cp',
        '-r', (Join-Path $root 'backend\requirements.txt'))
}
Copy-PayloadDirectory $wheels (Join-Path $stage 'python\Lib\site-packages')
Copy-PayloadDirectory (Join-Path $root 'backend\app') (Join-Path $stage 'backend\app')
Copy-PayloadDirectory (Join-Path $root 'backend\migrations') (Join-Path $stage 'backend\migrations')
Copy-PayloadDirectory (Join-Path $root 'frontend\dist') (Join-Path $stage 'frontend\dist')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'launch.py'), (Join-Path $PSScriptRoot 'manage.cmd'), $license -Destination $stage
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'service.xml') -Destination (Join-Path $stage 'IEMPService.xml')
Copy-Item -LiteralPath $winSW -Destination (Join-Path $stage 'IEMPService.exe')
Invoke-Checked $python @((Join-Path $PSScriptRoot 'prepare_seed_db.py'), $SeedDatabase, (Join-Path $stage 'seed_database.db'))

Invoke-Checked $python @((Join-Path $PSScriptRoot 'smoke.py'), $stage)
Push-Location -LiteralPath $PSScriptRoot
try {
    Invoke-Checked $compiler @('/V3', "/DOUTPUT=$OutputFile", "/DPAYLOAD=$stage",
        "/DREDIST=$redist", "/DREDIST_BUILD=$redistBuild", 'Setup.nsi')
} finally {
    Pop-Location
}
Get-FileHash -LiteralPath $OutputFile
