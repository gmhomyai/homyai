<#
.SYNOPSIS
    รีเซ็ตรหัสผ่านบัญชี HOMYAI KARAOKE ในเครื่องนี้ (สำหรับกรณีลืมรหัสผ่าน)

.DESCRIPTION
    - ไม่ระบุ -Username จะถามชื่อผู้ใช้ และแสดงรายชื่อบัญชีให้ก่อน
    - กรอกรหัสผ่านใหม่แบบซ่อน (SecureString) 2 ครั้ง ยาว 12-128 ตัวอักษร
    - เข้ารหัสด้วย scrypt ผ่าน reset-password.mjs (ไม่เก็บรหัสผ่านเป็นข้อความธรรมดา)
    - ตัวเลือก -RestartServer จะรีสตาร์ทเซิร์ฟเวอร์ 8787 เพื่อบังคับให้ทุกเครื่องออกจากระบบ
      (คิวเพลง/เพลงที่กำลังเล่นจะถูกรีเซ็ต)

.EXAMPLE
    .\reset-password.ps1

.EXAMPLE
    .\reset-password.ps1 -Username homyai001

.EXAMPLE
    .\reset-password.ps1 -Username homyai001 -RestartServer
#>
[CmdletBinding()]
param(
    [ValidatePattern('^[A-Za-z0-9_]{3,32}$')]
    [string]$Username,
    [switch]$RestartServer
)

$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()

function Get-NodePath {
    $candidates = @(
        (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
    )
    $command = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($command) { $candidates += $command.Source }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
    }
    throw 'ไม่พบ node.exe กรุณาติดตั้ง Node.js ก่อน'
}

function Show-Accounts {
    $mysql = @(
        'C:\xampp\mysql\bin\mysql.exe',
        (Get-Command mysql.exe -ErrorAction SilentlyContinue).Source
    ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
    if (-not $mysql) { return }
    $dbUser = if ($env:KARAOKE_DB_USER) { $env:KARAOKE_DB_USER } else { 'root' }
    $dbArgs = @('-u', $dbUser)
    if ($env:KARAOKE_DB_PASSWORD) { $dbArgs += "-p$($env:KARAOKE_DB_PASSWORD)" }
    $query = 'SELECT id,username,display_name,role,points,IF(is_active=1,"เปิด","ปิด") AS status FROM homyai_karaoke_accounts.members ORDER BY id;'
    Write-Host "`nบัญชีที่มีในระบบ:" -ForegroundColor Cyan
    try {
        & $mysql @dbArgs "--default-character-set=utf8mb4" -e $query
    } catch {
        Write-Host '(อ่านรายชื่อบัญชีไม่ได้ ไม่มีผลต่อการรีเซ็ต)' -ForegroundColor DarkYellow
    }
}

function Restart-KaraokeServer {
    param([string]$NodePath)
    $listener = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $listener) {
        Write-Host 'ไม่พบเซิร์ฟเวอร์ที่พอร์ต 8787 (อาจปิดอยู่แล้ว) ไม่ต้องรีสตาร์ท' -ForegroundColor DarkYellow
        return
    }
    $playerDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'karaoke-player'
    if (-not (Test-Path -LiteralPath (Join-Path $playerDir 'server.mjs'))) {
        Write-Warning "ไม่พบ $playerDir\server.mjs จึงรีสตาร์ทอัตโนมัติไม่ได้"
        return
    }
    Write-Host "กำลังหยุดเซิร์ฟเวอร์ PID $($listener.OwningProcess)..." -ForegroundColor Cyan
    Stop-Process -Id $listener.OwningProcess -Force
    Start-Sleep -Milliseconds 800
    if (-not $env:KARAOKE_LIBRARY_ROOT -and (Test-Path -LiteralPath 'G:\KaraokeData\Songs')) {
        $env:KARAOKE_LIBRARY_ROOT = 'G:\KaraokeData\Songs'
    }
    Write-Host 'กำลังเริ่มเซิร์ฟเวอร์ใหม่...' -ForegroundColor Cyan
    Start-Process -FilePath $NodePath -ArgumentList 'server.mjs' -WorkingDirectory $playerDir -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $playerDir 'server.log') `
        -RedirectStandardError (Join-Path $playerDir 'server.err.log') | Out-Null
    $ready = $false
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $response = Invoke-WebRequest -Uri 'http://127.0.0.1:8787/account' -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
            if ($response.StatusCode -in 200, 303) { $ready = $true; break }
        } catch {
            if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 303) { $ready = $true; break }
        }
    }
    if ($ready) {
        Write-Host 'เซิร์ฟเวอร์กลับมาออนไลน์แล้ว ทุกเครื่องต้องเข้าสู่ระบบใหม่' -ForegroundColor Green
    } else {
        Write-Warning "เซิร์ฟเวอร์ยังไม่ตอบสนอง ตรวจสอบที่ $playerDir\server.err.log"
    }
}

$node = Get-NodePath
$script = Join-Path $PSScriptRoot 'reset-password.mjs'
if (-not (Test-Path -LiteralPath $script)) { throw "ไม่พบสคริปต์ $script" }

Show-Accounts

if (-not $Username) {
    do {
        $Username = (Read-Host 'ชื่อผู้ใช้ที่ต้องการรีเซ็ตรหัสผ่าน').Trim()
        if ($Username -notmatch '^[A-Za-z0-9_]{3,32}$') {
            Write-Host 'ชื่อผู้ใช้ต้องมี 3-32 ตัว ใช้อักษรอังกฤษ ตัวเลข หรือ _' -ForegroundColor Yellow
        }
    } while ($Username -notmatch '^[A-Za-z0-9_]{3,32}$')
}

Write-Host "`nตั้งรหัสผ่านใหม่ให้บัญชี '$Username'" -ForegroundColor Cyan
Write-Host 'รหัสผ่านต้องยาว 12-128 ตัวอักษร และจะไม่แสดงบนหน้าจอ' -ForegroundColor DarkGray

$first = Read-Host 'รหัสผ่านใหม่' -AsSecureString
$second = Read-Host 'พิมพ์รหัสผ่านใหม่อีกครั้ง' -AsSecureString

$ptr1 = [IntPtr]::Zero
$ptr2 = [IntPtr]::Zero
$plain1 = $null
$plain2 = $null
try {
    $ptr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($first)
    $ptr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($second)
    $plain1 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr1)
    $plain2 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr2)

    if ($plain1 -cne $plain2) {
        Write-Host 'รหัสผ่านทั้งสองช่องไม่ตรงกัน ยังไม่ได้เปลี่ยน' -ForegroundColor Red
        exit 1
    }
    if ($plain1.Length -lt 12 -or $plain1.Length -gt 128) {
        Write-Host 'รหัสผ่านต้องยาว 12-128 ตัวอักษร ยังไม่ได้เปลี่ยน' -ForegroundColor Red
        exit 1
    }

    $plain1 | & $node $script $Username
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'รีเซ็ตรหัสผ่านไม่สำเร็จ' -ForegroundColor Red
        exit 1
    }
} finally {
    if ($ptr1 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr1) }
    if ($ptr2 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr2) }
    $plain1 = $null
    $plain2 = $null
    $first.Dispose()
    $second.Dispose()
}

$listening = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listening) {
    $answer = 'n'
    if ($RestartServer) {
        $answer = 'y'
    } else {
        Write-Host ''
        $answer = Read-Host 'เซิร์ฟเวอร์กำลังทำงานอยู่ รีสตาร์ทเพื่อบังคับให้ทุกเครื่องออกจากระบบหรือไม่? (คิว/เพลงที่เล่นอยู่จะหาย) [y/N]'
    }
    if ($answer -match '^[yY]') {
        Restart-KaraokeServer -NodePath $node
    } else {
        Write-Host 'ยังไม่รีสตาร์ท: session ที่ล็อกอินค้างไว้จะยังใช้ได้จนกว่าจะหมดอายุหรือรีสตาร์ทเซิร์ฟเวอร์' -ForegroundColor DarkYellow
    }
}

Write-Host "`nเสร็จแล้ว: บัญชี '$Username' ใช้รหัสผ่านใหม่ได้ทันที" -ForegroundColor Green
