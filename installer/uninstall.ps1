$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$expectedRoot = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Programs\Pulse Gym POS')).TrimEnd('\')
$installRoot = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
if (-not [string]::Equals($expectedRoot, $installRoot, [StringComparison]::OrdinalIgnoreCase)) {
    [System.Windows.Forms.MessageBox]::Show('The app path did not match the expected install folder. Nothing was removed.', 'Pulse Gym POS Uninstall', 'OK', 'Error') | Out-Null
    exit 1
}
if (Get-Process -Name 'Pulse Gym POS' -ErrorAction SilentlyContinue) {
    [System.Windows.Forms.MessageBox]::Show('Close Pulse Gym POS before uninstalling.', 'Pulse Gym POS Uninstall', 'OK', 'Information') | Out-Null
    exit 2
}
try {
    Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Pulse Gym POS.lnk') -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Pulse Gym POS') -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Pulse Gym POS' -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $installRoot -Recurse -Force
    [System.Windows.Forms.MessageBox]::Show('Pulse Gym POS was removed. The gym database and backup credentials were kept in your local app data folder.', 'Pulse Gym POS Uninstall', 'OK', 'Information') | Out-Null
} catch {
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Pulse Gym POS Uninstall', 'OK', 'Error') | Out-Null
    exit 1
}
