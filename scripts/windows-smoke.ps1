param(
    [string]$Binary = "src-tauri/target/debug/Yeonsik_Note.exe",
    [ValidateSet("personal", "public")][string]$Edition = "personal",
    [switch]$CheckSoma
)
$nativeFolder = if ($Edition -eq "public") { "cotek-public" } else { "personal-os" }
if ($CheckSoma -and -not $env:SOMA_TEST_ACCOUNTS) { throw "Missing local lab fixtures." }
$ErrorActionPreference = "Stop"
$executable = (Resolve-Path -LiteralPath $Binary).Path
$scratch = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("personal-os-smoke-" + [guid]::NewGuid()))
$runtimeRoots = @("${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application", "$env:LOCALAPPDATA\Microsoft\EdgeWebView\Application")
$runtime = Get-ChildItem -LiteralPath $runtimeRoots -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'msedgewebview2.exe') } |
    Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
if ($runtime) {
    $env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER = $runtime.FullName
    Write-Host "Windows smoke WebView2 $($runtime.Name)"
}
$env:APPDATA = Join-Path $scratch.FullName "Roaming"
$env:LOCALAPPDATA = Join-Path $scratch.FullName "Local"
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $scratch.FullName "WebView"
$env:YEONSIK_NOTE_ENV = Join-Path $scratch.FullName "smoke.env"
New-Item -ItemType Directory -Path $env:APPDATA, $env:LOCALAPPDATA, $env:WEBVIEW2_USER_DATA_FOLDER | Out-Null
Set-Content -LiteralPath $env:YEONSIK_NOTE_ENV -Value "SUPABASE_URL=" -Encoding ascii
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-address=127.0.0.1 --remote-debugging-port=$port"
$evidence = Join-Path $scratch.FullName "record-ids.json"
$steps = @("memo", "task", "verify", "reopen", "upgrade")
if ($CheckSoma) { $steps += "soma" }
$steps += @("damaged", "interactions")
foreach ($step in $steps) {
    if ($step -eq "interactions") {
        $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $scratch.FullName "ControlsWebView"
        New-Item -ItemType Directory -Path $env:WEBVIEW2_USER_DATA_FOLDER | Out-Null
    }
    if ($step -eq "upgrade") {
        # Reproduce a WebView-only install using the v2 mirror from our own
        # synthetic run. Retain the original checkpoint outside the app profile.
        $native = Join-Path $scratch.FullName "WebView\$nativeFolder\snapshot-v2.json"
        $backup = Join-Path $scratch.FullName "pre-upgrade.json"
        Move-Item -LiteralPath $native -Destination $backup
    }
    if ($step -eq "damaged") {
        # A separate, newly created profile. Never modify the previous run's checkpoint.
        $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $scratch.FullName "DamagedWebView"
        $profile = New-Item -ItemType Directory -Path (Join-Path $env:WEBVIEW2_USER_DATA_FOLDER $nativeFolder)
        $checkpoint = Join-Path $profile.FullName "snapshot-v2.json"
        $broken = '{"version":2,"revision":1,"snapshot":{"notes":[{"id":"n1","title":"fixture","content":42,"deviceId":"test","updatedAt":"2026-10-01T00:00:00Z","deletedAt":null}],"tasks":[]}}'
        [IO.File]::WriteAllText($checkpoint, $broken)
        $before = (Get-FileHash -LiteralPath $checkpoint).Hash
    }
    $errLog = Join-Path $scratch.FullName "$step.err"
    $app = Start-Process -FilePath $executable -WorkingDirectory $scratch.FullName -WindowStyle Hidden -PassThru -RedirectStandardError $errLog
    try {
        & node (Join-Path $PSScriptRoot "webview-smoke.mjs") $port $step $evidence $Edition
        if ($LASTEXITCODE -ne 0) {
            Get-Content -LiteralPath $errLog -Tail 12
            $app.Refresh()
            Write-Host "Session $($app.SessionId), window '$($app.MainWindowTitle)', WebView processes spawned by this app:"
            Get-CimInstance Win32_Process -Filter "ParentProcessId = $($app.Id)" | Select-Object Name, ProcessId
            throw "Windows WebView test failed in $step (exited=$($app.HasExited), exit=$($app.ExitCode))"
        }
    } finally {
        if (-not $app.HasExited) { $app.Kill(); $app.WaitForExit() }
    }
    if ($step -eq "upgrade" -and -not (Test-Path -LiteralPath $native -PathType Leaf)) {
        throw "The WebView upgrade did not recreate the native checkpoint."
    }
    if ($step -eq "damaged" -and (Get-FileHash -LiteralPath $checkpoint).Hash -ne $before) {
        throw "A failed native read changed the original checkpoint."
    }
    # Wait for this WebView to release the profile before the next cold start.
    for ($attempt=0; $attempt -lt 50; $attempt++) {
        try { Invoke-RestMethod "http://127.0.0.1:$port/json/version" -TimeoutSec 1 | Out-Null }
        catch { break }
        Start-Sleep -Milliseconds 150
    }
}
