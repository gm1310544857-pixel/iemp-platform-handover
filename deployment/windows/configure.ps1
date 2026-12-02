param(
    [Parameter(Mandatory)][ValidateSet('Stage','Install','Uninstall')][string]$Action,
    [ValidateRange(1,65535)][int]$Port = 8000,
    [ValidateSet(0,1)][int]$Lan = 0
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$installRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$expectedRoot = [IO.Path]::GetFullPath((Join-Path $env:ProgramW6432 'IEMP'))
if ($installRoot -ne $expectedRoot) { throw "Unexpected installation directory: $installRoot" }

$serviceName = 'IEMPPlatform'
$payload = Join-Path $installRoot 'payload'
$stage = Join-Path $installRoot 'staging'
$previous = Join-Path $installRoot 'previous'
$wrapper = Join-Path $payload 'IEMPService.exe'
$serviceRegistry = 'HKLM:\SYSTEM\CurrentControlSet\Services\IEMPPlatform'
$firewallName = 'IEMPPlatform.Intranet'
$data = Join-Path $env:ProgramData 'IEMP'
$database = Join-Path $data 'standard_time.db'
$settings = Join-Path $data 'settings.json'
$logDir = Join-Path $data 'logs'
$backupDir = Join-Path $data 'backups'

function Assert-RegularPath([string]$Path) {
    if ((Test-Path -LiteralPath $Path) -and (
        (Get-Item -LiteralPath $Path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint
    )) {
        throw "A reparse point is not supported at $Path"
    }
}

function Invoke-Checked([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$(Split-Path -Leaf $Executable) exited with code $LASTEXITCODE."
    }
}

function Protect-Data([bool]$WithService) {
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $admins = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
    $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    $acl.SetOwner($admins)
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($identity in @($admins, $system)) {
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    }
    if ($WithService) {
        $identity = [Security.Principal.NTAccount]::new("NT SERVICE\$serviceName").Translate(
            [Security.Principal.SecurityIdentifier])
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            $identity, 'Modify', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    }
    if (Test-Path -LiteralPath $data) {
        $owner = (Get-Acl -LiteralPath $data).GetOwner([Security.Principal.SecurityIdentifier]).Value
        if ($owner -notin @($admins.Value, $system.Value)) {
            throw "The existing IEMP data directory is not owned by Administrators or SYSTEM: $data"
        }
        Set-Acl -LiteralPath $data -AclObject $acl
    } else {
        [IO.Directory]::CreateDirectory($data, $acl) | Out-Null
    }
}

function Get-ManagedService {
    $service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    if ($service) {
        $image = (Get-ItemProperty -LiteralPath $serviceRegistry -Name ImagePath).ImagePath
        if ($image.Trim('"') -ne $wrapper) { throw "A different Windows service already uses $serviceName." }
    }
    return $service
}

function Stop-ManagedService {
    $service = Get-ManagedService
    if ($service -and $service.Status -ne 'Stopped') {
        $service.Stop()
        $service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(45))
    }
    if ($service) { $service.Dispose() }
}

function Set-LanRule([bool]$Enabled, [int]$LocalPort) {
    $rule = Get-NetFirewallRule -Name $firewallName -PolicyStore PersistentStore -ErrorAction SilentlyContinue
    if ($Enabled) {
        $options = @{
            Direction='Inbound'; Action='Allow'; Profile='Domain,Private'; Protocol='TCP'
            LocalPort=$LocalPort; RemoteAddress='LocalSubnet'; Program=(Join-Path $payload 'python\python.exe')
            Name=$firewallName; DisplayName='IEMP Platform (company local subnet)'; PolicyStore='PersistentStore'
        }
        if ($rule) { Remove-NetFirewallRule -Name $firewallName -PolicyStore PersistentStore }
        New-NetFirewallRule @options | Out-Null
    } elseif ($rule) {
        Remove-NetFirewallRule -Name $firewallName -PolicyStore PersistentStore
    }
}

function Start-Verified([int]$LocalPort) {
    Start-Service -Name $serviceName
    $address = "http://127.0.0.1:$LocalPort/api/health"
    $deadline = [DateTime]::UtcNow.AddSeconds(35)
    while ([DateTime]::UtcNow -lt $deadline) {
        try {
            $response = Invoke-RestMethod -Uri $address -TimeoutSec 2 -UseBasicParsing
            if ($response.status -eq 'ok' -and (Get-Service -Name $serviceName).Status -eq 'Running') { return }
        } catch { }
        Start-Sleep -Milliseconds 400
    }
    throw "The Windows service did not answer at $address. Check $logDir."
}

function Invoke-Launcher([string]$Root, [string[]]$Arguments) {
    $launchArguments = @('-B', (Join-Path $Root 'launch.py'), '--data-dir', $data) + $Arguments
    Invoke-Checked (Join-Path $Root 'python\python.exe') $launchArguments
}

function Remove-FirstInstallFile([string]$Path, [bool]$Existed) {
    if (-not $Existed -and (Test-Path -LiteralPath $Path)) {
        Remove-Item -LiteralPath $Path -Force
    }
}

foreach ($path in @($installRoot, $payload, $stage, $previous, $data, $database, $settings, $logDir, $backupDir,
        "$database-wal", "$database-shm", (Join-Path $data 'first-login.txt'))) {
    Assert-RegularPath $path
}

if ($Action -eq 'Stage') {
    if ((Test-Path -LiteralPath $stage) -and [IO.Path]::GetFullPath($stage) -eq (Join-Path $expectedRoot 'staging')) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
    exit 0
}

if ($Action -eq 'Uninstall') {
    if (Get-ManagedService) {
        Stop-ManagedService
        Invoke-Checked $wrapper @('uninstall')
    }
    Set-LanRule $false $Port
    exit 0
}

if (Test-Path -LiteralPath $previous) {
    throw "A previous installation requires attention. See $previous before retrying."
}
$hadService = [bool](Get-ManagedService)
$hadPayload = Test-Path -LiteralPath $payload
$hadDatabase = Test-Path -LiteralPath $database
$firstLogin = Join-Path $data 'first-login.txt'
$oldLogin = if (Test-Path -LiteralPath $firstLogin) { [IO.File]::ReadAllText($firstLogin) } else { $null }
$oldSettings = if (Test-Path -LiteralPath $settings) { [IO.File]::ReadAllText($settings) } else { $null }
$backup = $null
$switched = $false
$migrationStarted = $false
$wasRunning = $hadService -and (Get-Service -Name $serviceName).Status -eq 'Running'
$utf8 = [Text.UTF8Encoding]::new($false)

Protect-Data $hadService
New-Item -ItemType Directory -Path $logDir, $backupDir -Force | Out-Null

try {
    Stop-ManagedService
    if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
        throw "TCP port $Port is already in use. Run Setup again and select a free port."
    }
    if ($hadDatabase) {
        $stamp = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-fff')
        $backup = Join-Path $backupDir "before-install-$stamp.db"
        Invoke-Launcher $stage @('backup', $backup)
    }
    if ($hadPayload) { Move-Item -LiteralPath $payload -Destination $previous }
    Move-Item -LiteralPath $stage -Destination $payload
    $switched = $true
    $migrationStarted = $true
    Invoke-Launcher $payload @('prepare')
    $newSettings = @{ port=$Port; lan=[bool]$Lan }
    if ($null -ne $oldSettings) {
        $existingSettings = $oldSettings | ConvertFrom-Json
        $secureCookie = $existingSettings.PSObject.Properties['secure_cookie']
        if ($secureCookie) { $newSettings.secure_cookie = $secureCookie.Value }
    }
    [IO.File]::WriteAllText($settings, ($newSettings | ConvertTo-Json -Compress), $utf8)
    if (-not $hadService) { Invoke-Checked $wrapper @('install') }
    Invoke-Checked "$env:SystemRoot\System32\sc.exe" @('sidtype', $serviceName, 'unrestricted')
    Protect-Data $true
    Set-LanRule ([bool]$Lan) $Port
    Start-Verified $Port
} catch {
    $failure = $_
    $restored = $false
    try {
        if ($switched) {
            Stop-ManagedService
            if (-not $hadService -and (Get-ManagedService)) { Invoke-Checked $wrapper @('uninstall') }
            Move-Item -LiteralPath $payload -Destination $stage
        }
        if (Test-Path -LiteralPath $previous) { Move-Item -LiteralPath $previous -Destination $payload }
        if ($migrationStarted) {
            foreach ($sidecar in @("$database-wal", "$database-shm")) {
                if (Test-Path -LiteralPath $sidecar) { Remove-Item -LiteralPath $sidecar -Force }
            }
            if ($backup -and (Test-Path -LiteralPath $backup)) {
                Copy-Item -LiteralPath $backup -Destination $database -Force
            } else {
                Remove-FirstInstallFile $database $hadDatabase
            }
            if ($null -eq $oldLogin) {
                Remove-FirstInstallFile $firstLogin $false
            } else {
                [IO.File]::WriteAllText($firstLogin, $oldLogin, $utf8)
            }
            if ($null -ne $oldSettings) {
                [IO.File]::WriteAllText($settings, $oldSettings, $utf8)
            } else {
                Remove-FirstInstallFile $settings $false
            }
        }
        $restored = $true
    } catch {
        Write-Warning "Rollback program or data: $_"
    }
    if ($restored -and $wasRunning) {
        try {
            $old = $oldSettings | ConvertFrom-Json
            Start-Verified ([int]$old.port)
        } catch {
            Write-Warning "Rollback service restart: $_"
        }
    }
    if ($restored -and $migrationStarted) {
        try {
            if ($null -eq $oldSettings) {
                Set-LanRule $false $Port
            } else {
                $old = $oldSettings | ConvertFrom-Json
                Set-LanRule ([bool]$old.lan) ([int]$old.port)
            }
        } catch {
            Write-Warning "Rollback firewall: $_"
        }
    }
    throw $failure
}

if (Test-Path -LiteralPath $previous) {
    $verified = [IO.Path]::GetFullPath($previous)
    if ($verified -eq (Join-Path $expectedRoot 'previous')) {
        try { Remove-Item -LiteralPath $verified -Recurse -Force } catch { Write-Warning "Cleanup: $_" }
    }
}
Write-Output "IEMP Windows service is running at http://127.0.0.1:$Port/"
