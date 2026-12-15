param(
    [switch]$Uninstall,
    [switch]$RestartDesktop,
    [string]$DshHome = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$MjsScript = Join-Path $ScriptDir "install-dsh-plugin.mjs"

function Resolve-NodeBinary {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) {
        return $cmd.Source
    }
    $fallbacks = @(
        (Join-Path $env:ProgramFiles "nodejs\node.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe"),
        (Join-Path $env:USERPROFILE ".dsh\runtime\node\node.exe")
    )
    foreach ($cand in $fallbacks) {
        if ($cand -and (Test-Path $cand)) {
            return $cand
        }
    }
    throw "未找到 Node.js 可执行文件 (node.exe)，请确认已安装 Node.js 或 DeepSeek Harness 运行时。"
}

$NodeExe = Resolve-NodeBinary
$CliArgs = @($MjsScript)
if ($Uninstall) {
    $CliArgs += "--uninstall"
}
if ($RestartDesktop) {
    $CliArgs += "--restart-desktop"
}
if ($DshHome) {
    $CliArgs += @("--dsh-home", $DshHome)
}

& $NodeExe @CliArgs
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
