param(
    [switch]$Uninstall,
    [switch]$Repair,
    [switch]$RestartDesktop,
    [string]$DshHome = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$MjsScript = Join-Path $ScriptDir "install-dsh-plugin.mjs"

function Resolve-NodeRunner {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) {
        return @{ Exe = $cmd.Source; ElectronNode = $false }
    }
    $nodeFallbacks = @(
        (Join-Path $env:ProgramFiles "nodejs\node.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe"),
        (Join-Path $env:USERPROFILE ".dsh\runtime\node\node.exe")
    )
    foreach ($cand in $nodeFallbacks) {
        if ($cand -and (Test-Path $cand)) {
            return @{ Exe = $cand; ElectronNode = $false }
        }
    }
    # DSH 0.3+ unpacked desktop binary fallback (`ELECTRON_RUN_AS_NODE=1`, zero reliance on app.asar)
    $dshExeFallbacks = @(
        (Join-Path $env:LOCALAPPDATA "Programs\deepseek-harness\DeepSeek Harness.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\DeepSeek Harness\DeepSeek Harness.exe"),
        "D:\DeepSeek Harness\DeepSeek Harness.exe",
        (Join-Path $env:ProgramFiles "DeepSeek Harness\DeepSeek Harness.exe")
    )
    foreach ($dExe in $dshExeFallbacks) {
        if ($dExe -and (Test-Path $dExe)) {
            return @{ Exe = $dExe; ElectronNode = $true }
        }
    }
    throw "未找到 Node.js 或 DeepSeek Harness 运行时，请确认已安装 Node.js 或 DeepSeek Harness 0.3+。"
}

$Runner = Resolve-NodeRunner
$CliArgs = @($MjsScript)
if ($Uninstall) {
    $CliArgs += "--uninstall"
}
if ($Repair) {
    $CliArgs += "--repair"
}
if ($RestartDesktop) {
    $CliArgs += "--restart-desktop"
}
if ($DshHome) {
    $CliArgs += @("--dsh-home", $DshHome)
}

if ($Runner.ElectronNode) {
    $prevElectronEnv = $env:ELECTRON_RUN_AS_NODE
    try {
        $env:ELECTRON_RUN_AS_NODE = "1"
        & $Runner.Exe @CliArgs
    } finally {
        $env:ELECTRON_RUN_AS_NODE = $prevElectronEnv
    }
} else {
    & $Runner.Exe @CliArgs
}

if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
