param(
    [string]$LocalIp
)

$ErrorActionPreference = 'Stop'

if (-not $LocalIp) {
    $candidates = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
        Where-Object { $_.OperationalStatus -eq 'Up' } |
        ForEach-Object {
            $adapter = $_
            $_.GetIPProperties().UnicastAddresses |
                Where-Object {
                    $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and
                    -not $_.Address.IsLoopback -and
                    -not $_.Address.ToString().StartsWith('169.254.')
                } |
                ForEach-Object { [pscustomobject]@{ Alias = $adapter.Name; Ip = $_.Address.ToString() } }
        }
    $selected = $candidates | Sort-Object @{ Expression = { if ($_.Alias -match 'Wi-?Fi|Wireless') { 0 } else { 1 } } } | Select-Object -First 1
    if (-not $selected) { throw 'No active Wi-Fi/LAN IPv4 address was found. Connect to Wi-Fi and rerun this command.' }
    $LocalIp = $selected.Ip
}

$ip = [System.Net.IPAddress]::Parse($LocalIp)
if ($ip.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
    throw 'Use the computer Wi-Fi IPv4 address, such as 192.168.1.7.'
}

$certDirectory = Join-Path $PSScriptRoot '..\certs'
New-Item -ItemType Directory -Path $certDirectory -Force | Out-Null
$certDirectory = (Resolve-Path $certDirectory).Path
$caCertPath = Join-Path $certDirectory 'roadkind-local-ca.crt'
$caKeyPath = Join-Path $certDirectory 'roadkind-local-ca-key.pem'
$serverCertPath = Join-Path $certDirectory 'server-cert.pem'
$serverKeyPath = Join-Path $certDirectory 'server-key.pem'
$iphoneProfilePath = Join-Path $certDirectory 'roadkind-local-ca.mobileconfig'
$encoding = [System.Text.UTF8Encoding]::new($false)
$now = [DateTimeOffset]::UtcNow

function ConvertTo-Pem([string]$Label, [byte[]]$Bytes) {
    $base64 = [Convert]::ToBase64String($Bytes)
    $lines = for ($index = 0; $index -lt $base64.Length; $index += 64) {
        $base64.Substring($index, [Math]::Min(64, $base64.Length - $index))
    }
    return "-----BEGIN $Label-----`n$($lines -join "`n")`n-----END $Label-----`n"
}

if (-not (Test-Path $caCertPath) -or -not (Test-Path $caKeyPath)) {
    $caKey = [System.Security.Cryptography.RSA]::Create(3072)
    $caRequest = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=Roadkind Local Development CA', $caKey,
        [System.Security.Cryptography.HashAlgorithmName]::SHA256,
        [System.Security.Cryptography.RSASignaturePadding]::Pkcs1
    )
    $caRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $false, 0, $true))
    $caUsage = [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign -bor [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::CrlSign
    $caRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new($caUsage, $true))
    $caRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($caRequest.PublicKey, $false))
    $caCertificate = $caRequest.CreateSelfSigned($now.AddMinutes(-5), $now.AddYears(10))
    [System.IO.File]::WriteAllText($caCertPath, (ConvertTo-Pem 'CERTIFICATE' $caCertificate.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert)), $encoding)
    [System.IO.File]::WriteAllText($caKeyPath, (ConvertTo-Pem 'PRIVATE KEY' $caKey.ExportPkcs8PrivateKey()), $encoding)
} else {
    $caCertificate = [System.Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPemFile($caCertPath, $caKeyPath)
}

$certificateBase64 = [Convert]::ToBase64String($caCertificate.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert))
$profileUuid = [guid]::NewGuid().ToString().ToUpperInvariant()
$certificateUuid = [guid]::NewGuid().ToString().ToUpperInvariant()
$iphoneProfile = @"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadCertificateFileName</key><string>roadkind-local-ca.crt</string>
      <key>PayloadContent</key><data>$certificateBase64</data>
      <key>PayloadDisplayName</key><string>Roadkind Local Development CA</string>
      <key>PayloadIdentifier</key><string>com.roadkind.localdev.rootca</string>
      <key>PayloadType</key><string>com.apple.security.root</string>
      <key>PayloadUUID</key><string>$certificateUuid</string>
      <key>PayloadVersion</key><integer>1</integer>
    </dict>
  </array>
  <key>PayloadDisplayName</key><string>Roadkind Local HTTPS Testing</string>
  <key>PayloadIdentifier</key><string>com.roadkind.localdev.profile</string>
  <key>PayloadRemovalDisallowed</key><false/>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>$profileUuid</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict>
</plist>
"@
[System.IO.File]::WriteAllText($iphoneProfilePath, $iphoneProfile, $encoding)

$serverKey = [System.Security.Cryptography.RSA]::Create(2048)
$serverRequest = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
    "CN=$LocalIp", $serverKey,
    [System.Security.Cryptography.HashAlgorithmName]::SHA256,
    [System.Security.Cryptography.RSASignaturePadding]::Pkcs1
)
$serverRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
$serverUsage = [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment
$serverRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new($serverUsage, $true))
$eku = [System.Security.Cryptography.OidCollection]::new()
[void]$eku.Add([System.Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
$serverRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku, $false))
$san = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
$san.AddIpAddress($ip)
$san.AddIpAddress([System.Net.IPAddress]::Loopback)
$san.AddDnsName('localhost')
$serverRequest.CertificateExtensions.Add($san.Build())
$serial = [System.Security.Cryptography.RandomNumberGenerator]::GetBytes(16)
$issuedCertificate = $serverRequest.Create($caCertificate, $now.AddMinutes(-5), $now.AddDays(397), $serial)
$serverCertificate = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::CopyWithPrivateKey($issuedCertificate, $serverKey)
[System.IO.File]::WriteAllText($serverCertPath, (ConvertTo-Pem 'CERTIFICATE' $serverCertificate.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert)), $encoding)
[System.IO.File]::WriteAllText($serverKeyPath, (ConvertTo-Pem 'PRIVATE KEY' $serverKey.ExportPkcs8PrivateKey()), $encoding)

$rootStore = [System.Security.Cryptography.X509Certificates.X509Store]::new('Root', 'CurrentUser')
try {
    $rootStore.Open([System.Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite)
    if (-not ($rootStore.Certificates | Where-Object Thumbprint -eq $caCertificate.Thumbprint)) {
        $rootStore.Add($caCertificate)
    }
    $rootStore.Close()
} catch {
    try { $rootStore.Close() } catch { }
    & certutil.exe -user -f -addstore Root $caCertPath | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Could not trust the local certificate authority in the Windows user certificate store.' }
}

$fingerprint = (Get-FileHash -LiteralPath $caCertPath -Algorithm SHA256).Hash
Write-Host "HTTPS certificate created for $LocalIp and localhost."
Write-Host 'This development CA is trusted for your Windows user.'
Write-Host "Phone certificate file: $caCertPath"
Write-Host "iPhone install profile: $iphoneProfilePath"
Write-Host "CA SHA-256 fingerprint: $fingerprint"
Write-Host "Open https://$LocalIp`:5173 on a phone connected to this same Wi-Fi."
Write-Host 'After trusting the CA on the phone, restart Vite with npm run dev.'
