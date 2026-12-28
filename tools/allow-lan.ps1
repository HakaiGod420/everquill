# Run as Administrator (allow-lan.bat opens the UAC prompt for you).
# Fixes LAN access to Everquill on Wi-Fi networks marked "Public":
#  - Windows created inbound BLOCK rules named "node.exe" when a firewall prompt was cancelled;
#    explicit block rules win over the "Node.js JavaScript Runtime" allow rules, so the phone can't connect.
#  - Deletes those block rules and adds an explicit allow rule for TCP 8080 on every profile.
$ErrorActionPreference = 'Continue'
$log = Join-Path $PSScriptRoot 'allow-lan.log'
"$(Get-Date -Format o) allow-lan started (admin=$(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)))" | Out-File $log -Encoding utf8

foreach ($proto in @('TCP', 'UDP')) {
  $existing = netsh advfirewall firewall show rule name="node.exe" dir=in protocol=$proto 2>$null
  if ($LASTEXITCODE -eq 0) {
    netsh advfirewall firewall delete rule name="node.exe" dir=in protocol=$proto | Out-File $log -Append -Encoding utf8
    "deleted block rule node.exe ($proto)" | Out-File $log -Append -Encoding utf8
  } else {
    "no block rule node.exe ($proto)" | Out-File $log -Append -Encoding utf8
  }
}

# Explicit allow for the Everquill port on all profiles (works on Public Wi-Fi too).
netsh advfirewall firewall delete rule name="Everquill (TCP 8080)" dir=in 2>$null | Out-Null
netsh advfirewall firewall add rule name="Everquill (TCP 8080)" dir=in action=allow protocol=TCP localport=8080 profile=any | Out-File $log -Append -Encoding utf8

# Show the current inbound rules mentioning node / 8080 for the record.
netsh advfirewall firewall show rule name=all dir=in status=enabled | Select-String -Pattern 'Rule Name:.*(node|Neverquill|8080|Everquill)' -Context 0,3 | Out-File $log -Append -Encoding utf8

"$(Get-Date -Format o) allow-lan done" | Out-File $log -Append -Encoding utf8
