param([int]$Port = 3002)
$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location -LiteralPath $ProjectRoot
$env:GYM_BACKEND = "local"
$env:GYM_DATA_PATH = ".data/preview-demo.sqlite"
$env:GYM_WHATSAPP_DATA_PATH = ".data/preview-whatsapp"
$env:GYM_BROWSER_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"

$lastPort = $Port + 50
while ($Port -lt $lastPort) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
    try {
        $listener.Start()
        $listener.Stop()
        break
    } catch {
        $Port++
    }
}
if ($Port -ge $lastPort) { throw "No free preview port was found between $($lastPort - 50) and $($lastPort - 1)." }
Write-Host "Starting the updated gym POS at http://127.0.0.1:$Port"
npm.cmd run start -- --hostname 127.0.0.1 --port $Port
