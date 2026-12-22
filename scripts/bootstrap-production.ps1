[CmdletBinding()]
param(
  [ValidateSet('Production', 'Local')]
  [string]$Target = 'Production',
  [string]$BaseUrl
)

$ErrorActionPreference = "Stop"

function Convert-SecureStringToPlainText([System.Security.SecureString]$Value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  }
}

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$secretPath = if ($Target -eq 'Local') { Join-Path $repositoryRoot '.dev.vars' } else { Join-Path $repositoryRoot '.secrets\production-bootstrap' }
if ([string]::IsNullOrWhiteSpace($BaseUrl)) {
  if ($Target -eq 'Local') { $BaseUrl = 'http://127.0.0.1:8787' }
  else { throw 'Specify the verified HTTPS deployment origin with -BaseUrl.' }
}
$endpoint = [Uri]$BaseUrl
if (-not $endpoint.IsAbsoluteUri -or $endpoint.UserInfo -or $endpoint.Query -or $endpoint.Fragment -or $endpoint.AbsolutePath -ne '/') {
  throw 'BaseUrl must be an absolute origin without a path, user information, query or fragment.'
}
if ($Target -eq 'Local' -and ($endpoint.Host -notin @('localhost', '127.0.0.1') -or $endpoint.Scheme -notin @('http', 'https'))) {
  throw 'Local bootstrap only sends the local setup secret to localhost or 127.0.0.1.'
}
if ($Target -eq 'Production' -and $endpoint.Scheme -ne 'https') {
  throw 'Production bootstrap requires an HTTPS origin.'
}
if (-not (Test-Path -LiteralPath $secretPath -PathType Leaf)) {
  throw "Bootstrap secret file not found: $secretPath. Retrieve the secret through your approved secret storage."
}

$setupSecret = if ($Target -eq 'Local') {
  $line = Get-Content -LiteralPath $secretPath | Where-Object { $_ -match '^\s*BOOTSTRAP_SECRET\s*=' } | Select-Object -Last 1
  if (-not $line) { throw 'BOOTSTRAP_SECRET is missing from .dev.vars.' }
  (($line -replace '^\s*BOOTSTRAP_SECRET\s*=\s*', '').Trim()).Trim('"', "'")
} else { [System.IO.File]::ReadAllText($secretPath).Trim() }
if ($setupSecret.Length -lt 32) {
  throw "Bootstrap secret file is empty or too short."
}

$email = (Read-Host "Super-admin email address").Trim()
$displayName = (Read-Host "Super-admin display name").Trim()
$securePassword = $null
$securePasswordConfirmation = $null

try {
  $securePassword = Read-Host "Choose an initial password (12+ characters)" -AsSecureString
  if ($securePassword.Length -lt 12 -or $securePassword.Length -gt 128) {
    throw "The initial password must contain 12 to 128 characters."
  }

  $securePasswordConfirmation = Read-Host "Confirm the initial password" -AsSecureString
  $password = Convert-SecureStringToPlainText $securePassword
  $passwordConfirmation = Convert-SecureStringToPlainText $securePasswordConfirmation
  if ($password -cne $passwordConfirmation) {
    throw "The password entries did not match."
  }

  $body = @{
    email       = $email
    displayName = $displayName
    password    = $password
  } | ConvertTo-Json -Compress

  $uri = "$($BaseUrl.TrimEnd('/'))/api/auth/bootstrap"
  $result = Invoke-RestMethod -Method Post -Uri $uri `
    -MaximumRedirection 0 `
    -Headers @{ "X-Setup-Secret" = $setupSecret } `
    -ContentType "application/json" `
    -Body $body

  if (-not $result.authenticated -or $result.actor.globalRole -ne "super_admin") {
    throw "The server response did not confirm super-admin creation."
  }

  Write-Host "Created the first super-admin account for $($result.actor.email)."
  $signInUrl = if ($Target -eq 'Local') { 'http://127.0.0.1:5173' } else { $BaseUrl.TrimEnd('/') }
  Write-Host "Sign in at $signInUrl with that email and the password you entered."
  if ($Target -eq 'Production') { Write-Host 'After verifying sign-in, remove BOOTSTRAP_SECRET from the Worker and delete the local secret file.' }
} catch {
  $detail = $_.ErrorDetails.Message
  if ([string]::IsNullOrWhiteSpace($detail)) {
    throw "Bootstrap failed: $($_.Exception.Message)"
  }
  throw "Bootstrap failed: $detail"
} finally {
  $setupSecret = $null
  $password = $null
  $passwordConfirmation = $null
  $body = $null
  if ($securePassword) { $securePassword.Dispose() }
  if ($securePasswordConfirmation) { $securePasswordConfirmation.Dispose() }
}
