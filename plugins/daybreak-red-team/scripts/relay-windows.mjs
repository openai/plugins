import { powershellQuote } from './relay-archive.mjs';

// Keep proxy and connector settings local to the operator's terminal. Only
// the values of these options are passed through to the native executable.
const proxyOptions = String.raw`
  $ca = ''
  if ($args.Count -ge 1 -and $args[0] -ceq '--prompt-target-proxy') {
    $index = 1
    $proxy = Read-Host 'HTTP(S) proxy URL with a literal loopback IP and port'
    if ($proxy -clike 'https://*') {
      $ca = Read-Host 'Absolute proxy listener CA path (blank for system trust)'
    }
  } elseif ($args.Count -ge 2 -and $args[0] -ceq '--target-proxy') {
    $index = 2
    $proxy = $args[1]
    if ($args.Count -gt 2 -and $args[2] -ceq '--target-proxy-ca') {
      if ($args.Count -lt 4 -or !$args[3]) { throw 'Expected a proxy CA path.' }
      $index = 4
      $ca = $args[3]
    }
  } else {
    throw 'Use --prompt-target-proxy or --target-proxy URL [--target-proxy-ca PATH].'
  }
  $capabilities = & $binary capabilities
  if ($LASTEXITCODE -ne 0 -or $capabilities -cnotcontains 'target-proxy-v1') {
    throw 'Pinned relay missing required capability: target-proxy-v1'
  }
  if ($proxy -clike 'https://*') {
    if ($capabilities -cnotcontains 'target-proxy-tls-v1') {
      throw 'Pinned relay missing required capability: target-proxy-tls-v1'
    }
  } elseif ($proxy -cnotlike 'http://*' -or $ca) {
    throw 'Expected an HTTP(S) proxy URL. A proxy CA requires HTTPS.'
  }
  $relayArgs += @('--target-proxy', $proxy)
  if ($ca) {
    if ($ca -notmatch '^[a-z]:[\\/]') { throw 'Expected an absolute proxy CA path.' }
    $relayArgs += @('--target-proxy-ca', $ca)
  }`;

// Keep the launcher beside its inputs. Absolute paths avoid changing the
// caller's working directory or depending on PowerShell's current location.
export function windowsRelayLauncher(platform, checksum, listener, scope, targetProxy) {
  const options = ['--listener', listener, ...scope.flat()].map(powershellQuote).join(', ');
  return String.raw`$ErrorActionPreference = 'Stop'
$session = Join-Path $PSScriptRoot 'session.json'
$binary = Join-Path $PSScriptRoot 'lida-relay.exe'
function Assert-RelayFile($path) {
  $item = Get-Item -LiteralPath $path -Force
  if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Invalid relay bundle file.'
  }
}
Assert-RelayFile $session
try {
  Assert-RelayFile $binary
  $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  if ($arch -ne '${platform === 'windows-arm64' ? 'ARM64' : 'AMD64'}') {
    [Console]::Error.WriteLine('This relay bundle requires native ${platform}.')
    exit 78
  }
  if ((Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash -ne '${checksum}') {
    throw 'Relay checksum mismatch.'
  }
  $relayArgs = @('run', '--session-file', $session, ${options})
  $index = 0${targetProxy ? proxyOptions : ''}
  if ($args.Count -gt $index) {
    if ($args.Count -ne ($index + 1) -or $args[$index] -notmatch '^[a-z]:[\\/]') {
      throw 'Expected one absolute connector config path.'
    }
    $relayArgs += @('--connector-config', $args[$index])
  }
  # Windows PowerShell uses legacy command-line quoting. A literal double
  # quote cannot be part of an IP proxy URL or a Windows file name.
  if ($relayArgs -match '"') { throw 'Invalid relay argument.' }
  & $binary @relayArgs
  exit $LASTEXITCODE
} finally {
  Remove-Item -LiteralPath $session -Force
}
`;
}
