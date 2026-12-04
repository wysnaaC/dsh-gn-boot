param(
  [Parameter(Mandatory=$true)][ValidateSet("status","bind","restore")][string]$Action,
  [Parameter(Mandatory=$true)][string]$AppPath,
  [Parameter(Mandatory=$true)][string]$KitDir,
  [Parameter(Mandatory=$true)][string]$Launcher,
  [Parameter(Mandatory=$true)][string]$Out,
  [switch]$Takeover,
  [switch]$Desktop
)
$ErrorActionPreference = "Stop"
$sh = New-Object -ComObject WScript.Shell
$appName = [IO.Path]::GetFileName($AppPath)
$launcherName = [IO.Path]::GetFileName($Launcher)
$backupDir = Join-Path $KitDir "backup-shortcuts"
$manifestPath = Join-Path $backupDir "manifest.json"
$createdPath = Join-Path $KitDir "created-shortcuts.json"
$errors = New-Object System.Collections.ArrayList

function Read-JsonList([string]$path) {
  if (Test-Path -LiteralPath $path) {
    try {
      $raw = [IO.File]::ReadAllText($path)
      if ($raw.Trim() -eq "") { return @() }
      $data = ConvertFrom-Json -InputObject $raw
      if ($null -eq $data) { return @() }
      return @($data)
    } catch { return @() }
  }
  return @()
}

function Write-JsonList([string]$path, $items) {
  $dir = Split-Path -Parent $path
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $list = @($items)
  $parts = @()
  foreach ($item in $list) {
    if ($null -eq $item) { continue }
    $parts += (ConvertTo-Json -InputObject $item -Depth 8 -Compress)
  }
  $json = "[" + ($parts -join ",") + "]"
  [IO.File]::WriteAllText($path, $json, (New-Object System.Text.UTF8Encoding($false)))
}

function Get-ShortcutFiles {
  $dirs = New-Object System.Collections.ArrayList
  $known = @(
    [Environment]::GetFolderPath("Programs"),
    [Environment]::GetFolderPath("CommonPrograms"),
    [Environment]::GetFolderPath("Desktop"),
    [Environment]::GetFolderPath("CommonDesktopDirectory"),
    (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")
  )
  foreach ($d in $known) {
    if ($d -and (Test-Path -LiteralPath $d)) { [void]$dirs.Add($d) }
  }
  $files = New-Object System.Collections.ArrayList
  foreach ($d in ($dirs | Select-Object -Unique)) {
    Get-ChildItem -LiteralPath $d -Filter *.lnk -File -Recurse -Depth 2 -ErrorAction SilentlyContinue | ForEach-Object { [void]$files.Add($_.FullName) }
  }
  return @($files | Select-Object -Unique)
}

function Get-Candidates {
  $list = New-Object System.Collections.ArrayList
  foreach ($f in (Get-ShortcutFiles)) {
    try { $sc = $sh.CreateShortcut($f) } catch { continue }
    $t = $sc.TargetPath
    if (-not $t) { continue }
    $base = [IO.Path]::GetFileName($t)
    $name = [IO.Path]::GetFileNameWithoutExtension($f)
    $ours = $sc.Arguments -like ("*" + $launcherName + "*")
    $isApp = ($t -ieq $AppPath) -or ($base -ieq $appName) -or ($name -like "*DeepSeek Harness*") -or ($sc.Arguments -like "*DeepSeekHarness*") -or ($sc.Arguments -like "*dsh-gn-boot*")
    if (-not $isApp) { continue }
    [void]$list.Add([pscustomobject]@{ path = $f; target = $t; arguments = $sc.Arguments; bound = [bool]$ours })
  }
  return @($list)
}

function Get-DedicatedPaths {
  $paths = New-Object System.Collections.ArrayList
  $programs = [Environment]::GetFolderPath("Programs")
  if ($programs) { [void]$paths.Add((Join-Path $programs "DeepSeek Harness (GN-0000).lnk")) }
  $desktop = [Environment]::GetFolderPath("Desktop")
  if ($desktop) { [void]$paths.Add((Join-Path $desktop "DeepSeek Harness (GN-0000).lnk")) }
  return @($paths)
}

function Set-LauncherShortcut([string]$path, [bool]$force) {
  $dir = Split-Path -Parent $path
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  if ((Test-Path -LiteralPath $path) -and -not $force) { return $false }
  $sc = $sh.CreateShortcut($path)
  $sc.TargetPath = (Join-Path $env:WINDIR "System32\wscript.exe")
  $q = [char]34
  $sc.Arguments = $q + $Launcher + $q
  $sc.WorkingDirectory = $KitDir
  $sc.IconLocation = $AppPath + ",0"
  $sc.Description = "DeepSeek Harness (GN-0000 startup animation)"
  $sc.Save()
  return $true
}

function Backup-Shortcut([string]$path, $manifest) {
  foreach ($m in $manifest) { if ($m.path -ieq $path) { return $manifest } }
  if (-not (Test-Path -LiteralPath $backupDir)) { New-Item -ItemType Directory -Force -Path $backupDir | Out-Null }
  $key = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($path)).Replace("/","_").Replace("+","-").Replace("=","")
  $bak = Join-Path $backupDir ($key + ".lnk")
  Copy-Item -LiteralPath $path -Destination $bak -Force
  $sc = $sh.CreateShortcut($path)
  $entry = [pscustomobject]@{ path = $path; backup = $bak; target = $sc.TargetPath; arguments = $sc.Arguments; boundAt = (Get-Date).ToString("o") }
  return @($manifest) + @($entry)
}

try {
  $manifest = Read-JsonList $manifestPath
  $created = @(Read-JsonList $createdPath | ForEach-Object { if ($_ -is [string]) { $_ } elseif ($_.path) { [string]$_.path } else { $null } } | Where-Object { $_ })
  $candidates = Get-Candidates
  $dedicated = Get-DedicatedPaths
  $rewritten = New-Object System.Collections.ArrayList
  $restored = New-Object System.Collections.ArrayList
  $createdNow = New-Object System.Collections.ArrayList

  if ($Action -eq "status") {
    # report only
  } elseif ($Action -eq "bind") {
    if ($Takeover) {
      foreach ($c in $candidates) {
        if ($c.bound) { continue }
        try {
          $manifest = Backup-Shortcut $c.path $manifest
          $sc = $sh.CreateShortcut($c.path)
          $sc.TargetPath = (Join-Path $env:WINDIR "System32\wscript.exe")
          $q = [char]34
  $sc.Arguments = $q + $Launcher + $q
          $sc.WorkingDirectory = $KitDir
          $sc.IconLocation = $AppPath + ",0"
          $sc.Description = "DeepSeek Harness (GN-0000 startup animation)"
          $sc.Save()
          [void]$rewritten.Add($c.path)
        } catch { [void]$errors.Add($c.path + ": " + $_.Exception.Message) }
      }
    }
    $targets = @($dedicated[0])
    if ($Desktop) { $targets = @($dedicated[0], $dedicated[1]) }
    foreach ($p in $targets) {
      try {
        if (Set-LauncherShortcut $p $true) { [void]$createdNow.Add($p) }
      } catch { [void]$errors.Add($p + ": " + $_.Exception.Message) }
    }
    if ($createdNow.Count -gt 0) {
      foreach ($p in $createdNow) { if (-not ($created -contains $p)) { $created += $p } }
      Write-JsonList $createdPath $created
    }
    Write-JsonList $manifestPath $manifest
  } elseif ($Action -eq "restore") {
    foreach ($m in $manifest) {
      try {
        if (Test-Path -LiteralPath $m.backup) {
          Copy-Item -LiteralPath $m.backup -Destination $m.path -Force
          Remove-Item -LiteralPath $m.backup -Force -ErrorAction SilentlyContinue
          [void]$restored.Add($m.path)
        } else { [void]$errors.Add($m.path + ": backup missing") }
      } catch { [void]$errors.Add($m.path + ": " + $_.Exception.Message) }
    }
    foreach ($p in $created) {
      try { if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } } catch { [void]$errors.Add($p + ": " + $_.Exception.Message) }
    }
    foreach ($p in (Get-DedicatedPaths)) {
      try { if (Test-Path -LiteralPath $p) { $sc = $sh.CreateShortcut($p); if ($sc.Arguments -like ("*" + $launcherName + "*")) { Remove-Item -LiteralPath $p -Force } } } catch {}
    }
    Remove-Item -LiteralPath $manifestPath -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $createdPath -Force -ErrorAction SilentlyContinue
    $manifest = @()
    $created = @()
  }

  $candidates = Get-Candidates
  $dedicatedExisting = @($dedicated | Where-Object { Test-Path -LiteralPath $_ })
  $bound = @($candidates | Where-Object { $_.bound })
  $result = [pscustomobject]@{
    ok = $true
    action = $Action
    appPath = $AppPath
    kitDir = $KitDir
    candidates = @($candidates)
    boundCount = $bound.Count
    boundPaths = @($bound | ForEach-Object { $_.path })
    rewritten = @($rewritten)
    restored = @($restored)
    dedicated = @($dedicatedExisting)
    manifestCount = @($manifest).Count
    errors = @($errors)
  }
  $json = ConvertTo-Json -InputObject $result -Depth 8 -Compress
  [IO.File]::WriteAllText($Out, $json, (New-Object System.Text.UTF8Encoding($false)))
  exit 0
} catch {
  $err = [pscustomobject]@{ ok = $false; action = $Action; error = $_.Exception.Message; errors = @($errors) }
  try { [IO.File]::WriteAllText($Out, (ConvertTo-Json -InputObject $err -Depth 6 -Compress), (New-Object System.Text.UTF8Encoding($false))) } catch {}
  exit 1
}