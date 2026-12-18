Copy-Item -LiteralPath 'C:\xampp\php\php.ini' -Destination 'C:\xampp\php\php.ini.nexodoa.bak' -Force
$content = Get-Content -LiteralPath 'C:\xampp\php\php.ini'
$content = $content -replace '^;?\s*extension=zip\s*$','extension=zip'
Set-Content -LiteralPath 'C:\xampp\php\php.ini' -Value $content
& 'C:\xampp\php\php.exe' '-m' | Select-String -Pattern '^zip$'
