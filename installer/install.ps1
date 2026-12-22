$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$installRoot = Join-Path $env:LOCALAPPDATA 'Programs\Pulse Gym POS'
$process = Get-Process -Name 'Pulse Gym POS' -ErrorAction SilentlyContinue
if ($process) {
    [System.Windows.Forms.MessageBox]::Show('Close Pulse Gym POS before installing or updating it.', 'Pulse Gym POS Setup', 'OK', 'Information') | Out-Null
    exit 2
}
try {
    New-Item -ItemType Directory -Path $installRoot -Force | Out-Null
    Expand-Archive -LiteralPath (Join-Path $PSScriptRoot 'gym-pos.zip') -DestinationPath $installRoot -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'uninstall.ps1') -Destination (Join-Path $installRoot 'uninstall.ps1') -Force
    $exe = Join-Path $installRoot 'Pulse Gym POS.exe'
    if (-not (Test-Path -LiteralPath $exe)) { throw 'The POS application file is missing after extraction.' }

    $shell = New-Object -ComObject WScript.Shell
    $desktopShortcut = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Pulse Gym POS.lnk'))
    $desktopShortcut.TargetPath = $exe
    $desktopShortcut.WorkingDirectory = $installRoot
    $desktopShortcut.IconLocation = "$exe,0"
    $desktopShortcut.Save()

    $startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Pulse Gym POS'
    New-Item -ItemType Directory -Path $startMenu -Force | Out-Null
    $startShortcut = $shell.CreateShortcut((Join-Path $startMenu 'Pulse Gym POS.lnk'))
    $startShortcut.TargetPath = $exe
    $startShortcut.WorkingDirectory = $installRoot
    $startShortcut.IconLocation = "$exe,0"
    $startShortcut.Save()

    $uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Pulse Gym POS'
    New-Item -Path $uninstallKey -Force | Out-Null
    Set-ItemProperty -Path $uninstallKey -Name DisplayName -Value 'Pulse Gym POS'
    Set-ItemProperty -Path $uninstallKey -Name DisplayVersion -Value '1.0.0'
    Set-ItemProperty -Path $uninstallKey -Name Publisher -Value 'Hackershub.company.com'
    Set-ItemProperty -Path $uninstallKey -Name InstallLocation -Value $installRoot
    Set-ItemProperty -Path $uninstallKey -Name UninstallString -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $installRoot 'uninstall.ps1')`""
    New-ItemProperty -Path $uninstallKey -Name NoModify -Value 1 -PropertyType DWord -Force | Out-Null
    New-ItemProperty -Path $uninstallKey -Name NoRepair -Value 1 -PropertyType DWord -Force | Out-Null

    Start-Process -FilePath $exe -WorkingDirectory $installRoot
    [System.Windows.Forms.MessageBox]::Show('Pulse Gym POS has been installed. Your local data is stored separately and stays on this laptop.', 'Pulse Gym POS Setup', 'OK', 'Information') | Out-Null
} catch {
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Pulse Gym POS Setup', 'OK', 'Error') | Out-Null
    exit 1
}
