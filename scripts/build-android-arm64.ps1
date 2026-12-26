param(
    [ValidateSet("aarch64", "x86_64")]
    [string]$Target = "aarch64"
)

$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$abi, $flavor, $gradleFlavor = switch ($Target) {
    "aarch64" { "arm64-v8a", "arm64", "Arm64" }
    "x86_64"  { "x86_64", "x86_64", "X86_64" }
}
$jniLibrary = Join-Path $projectRoot "src-tauri\gen\android\app\src\main\jniLibs\$abi\libyeonsik_note_lib.so"
$logDirectory = Join-Path $projectRoot "src-tauri\target"
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$buildLog = Join-Path $logDirectory "android-$flavor-build.log"

function Get-StreamSha256([System.IO.Stream]$Stream) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($Stream)) }
    finally { $sha.Dispose(); $Stream.Dispose() }
}

Push-Location $projectRoot
try {
    # The CLI compiles Rust with Tauri's embedded production frontend first.
    # Windows PowerShell 5 treats native stderr as ErrorRecord; decide success
    # from the process exit code, not Tauri's informational stderr output.
    $ErrorActionPreference = "Continue"
    & node node_modules/@tauri-apps/cli/tauri.js android build --debug --target $Target --apk --ci *> $buildLog
    $tauriExit = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    if ($tauriExit -eq 0) {
        Get-Content -LiteralPath $buildLog -Tail 20
        return
    }
    $log = Get-Content -LiteralPath $buildLog -Raw
    $log = [regex]::Replace($log, [char]27 + '\[[0-9;]*m', '')
    if ($log -notmatch "Creation symbolic link is not allowed for this system" -or
        $log -notmatch "Finished .* profile") {
        throw "Android compilation failed. Inspect $buildLog"
    }
    Push-Location (Join-Path $projectRoot "src-tauri")
    try {
        $metadata = & cargo metadata --no-deps --locked --format-version 1
        if ($LASTEXITCODE -ne 0) { throw "Cargo target directory could not be resolved." }
        $targetDirectory = ($metadata | ConvertFrom-Json).target_directory
    } finally { Pop-Location }
    $nativeLibrary = Join-Path $targetDirectory "$Target-linux-android\debug\libyeonsik_note_lib.so"
    if (-not (Test-Path -LiteralPath $nativeLibrary)) { throw "Compiled native library is missing." }
    # Rust may reuse an unchanged artifact; the successful compile in this run
    # is the freshness proof. Never bypass compilation for a different failure.
    New-Item -ItemType Directory -Path (Split-Path $jniLibrary) -Force | Out-Null
    Copy-Item -LiteralPath $nativeLibrary -Destination $jniLibrary -Force
    $compiledHash = Get-StreamSha256 ([System.IO.File]::OpenRead($nativeLibrary))
    if ((Get-StreamSha256 ([System.IO.File]::OpenRead($jniLibrary))) -ne $compiledHash) {
        throw "Native library copy verification failed."
    }
    Push-Location (Join-Path $projectRoot "src-tauri\gen\android")
    try {
        & .\gradlew.bat ":app:assemble${gradleFlavor}Debug" -x ":app:rustBuild${gradleFlavor}Debug" --console=plain
        if ($LASTEXITCODE -ne 0) { throw "Android APK packaging failed." }
    } finally { Pop-Location }
    $apk = Join-Path $projectRoot "src-tauri\gen\android\app\build\outputs\apk\$flavor\debug\app-$flavor-debug.apk"
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($apk)
    try {
        $entry = $archive.GetEntry("lib/$abi/libyeonsik_note_lib.so")
        if ($null -eq $entry) { throw "APK is missing its native library." }
        if ((Get-StreamSha256 ($entry.Open())) -ne $compiledHash) { throw "APK contains a different native library." }
    } finally { $archive.Dispose() }
    Write-Output "Android $abi debug APK: $apk"
} finally { Pop-Location }
