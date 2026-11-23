param([Parameter(Mandatory=$true)][string]$Username)

$ErrorActionPreference = 'Stop'
$first = Read-Host 'รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)' -AsSecureString
$second = Read-Host 'พิมพ์รหัสผ่านใหม่อีกครั้ง' -AsSecureString
$ptr1 = [IntPtr]::Zero
$ptr2 = [IntPtr]::Zero
$a = $null
$b = $null
try {
    $ptr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($first)
    $ptr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($second)
    $a = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr1)
    $b = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr2)
    if ($a -cne $b) {
        Write-Host 'รหัสผ่านไม่ตรงกัน ยังไม่ได้เปลี่ยน'
        exit 1
    }
    $OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
    $node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
    $a | & $node (Join-Path $PSScriptRoot 'reset-password.mjs') $Username
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    if ($ptr1 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr1) }
    if ($ptr2 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr2) }
    $a = $null
    $b = $null
    $first.Dispose()
    $second.Dispose()
}
