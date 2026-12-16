$ErrorActionPreference = 'Stop'

# A single long-lived sound worker. It compiles the small native bridge once,
# reports readiness, and then serves task lines from stdin. The Host keeps the
# queue and timing guards; this process only performs one task at a time. The
# Host kills the worker after a protected first playback when another task must
# preempt the current strong reminder; natural completion keeps the worker warm
# for the next task.
#
# Task line (tab-separated, paths/markers base64-encoded UTF-8):
#   play <id> <once|strong> <file> <soundMs> <durationMs> <intervalMs> <parentPid> <exe> <title> <skipWhenFocused> <stateFile>
# Events are JSON lines:
#   {"event":"ready"} / {"event":"first","id":"1"} / {"event":"done","id":"1"} / {"event":"skipped","id":"1"} / {"event":"error","id":"1","message":"..."}

function Decode-Text([string]$value) {
  if ([string]::IsNullOrEmpty($value)) { return '' }
  return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($value))
}

function Write-WorkerEvent([string]$name, [string]$id, [string]$message = '') {
  $payload = [ordered]@{ event = $name; id = $id }
  if (-not [string]::IsNullOrEmpty($message)) { $payload.message = $message }
  [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class DshReminderNative {
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("winmm.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool PlaySound(string pszSound, IntPtr hmod, uint fdwSound);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  public static uint LastInputTime() {
    var info = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) };
    if (!GetLastInputInfo(ref info)) return 0;
    return info.dwTime;
  }
  public static string ForegroundTitle() {
    var handle = GetForegroundWindow();
    var text = new StringBuilder(512);
    GetWindowText(handle, text, text.Capacity);
    return text.ToString();
  }
  public static uint ForegroundProcessId() {
    var handle = GetForegroundWindow();
    uint id;
    GetWindowThreadProcessId(handle, out id);
    return id;
  }
  public static bool StartSound(string file) {
    return PlaySound(file, IntPtr.Zero, 0x00020003);
  }
  public static bool PlaySoundSync(string file) {
    return PlaySound(file, IntPtr.Zero, 0x00020002);
  }
  public static void StopSound() {
    PlaySound(null, IntPtr.Zero, 0);
  }
}
"@

function Test-DshForeground([string]$expectedExe, [string]$titleMarker) {
  try {
    $fgPid = [DshReminderNative]::ForegroundProcessId()
    if ($fgPid -le 0) { return $false }
    $fgPath = ''
    try {
      $fg = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
      if ($fg -ne $null) { $fgPath = [string]$fg.Path }
    } catch { $fgPath = '' }
    $title = [DshReminderNative]::ForegroundTitle()
    $isDshExe = $expectedExe -ne '' -and $fgPath -ne '' -and ($fgPath -ieq $expectedExe)
    $isDshTitle = $titleMarker -ne '' -and $title -ne '' -and ($title.IndexOf($titleMarker, [StringComparison]::OrdinalIgnoreCase) -ge 0)
    return ($isDshExe -or $isDshTitle)
  } catch {
    return $false
  }
}

function Test-WorkPageActive([string]$stateFile) {
  if ([string]::IsNullOrEmpty($stateFile)) { return $false }
  try {
    $state = Get-Content -LiteralPath $stateFile -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    return ($state.workPageActive -eq $true)
  } catch {
    return $false
  }
}

Write-WorkerEvent 'ready' ''

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if ($line -eq '' ) { continue }
  if ($line -eq 'quit') { break }

  $parts = $line.Split([char]9)
  if ($parts.Length -lt 8 -or $parts[0] -ne 'play') {
    Write-WorkerEvent 'error' '' 'bad-command'
    continue
  }

  $id = [string]$parts[1]
  $mode = [string]$parts[2]
  try {
    $sound = Decode-Text ([string]$parts[3])
    $soundMs = [long]$parts[4]
    $durationMs = [long]$parts[5]
    $intervalMs = [int]$parts[6]
    $parentPid = [int]$parts[7]
    $expectedExe = if ($parts.Length -gt 8) { Decode-Text ([string]$parts[8]) } else { '' }
    $titleMarker = if ($parts.Length -gt 9) { Decode-Text ([string]$parts[9]) } else { '' }
    $skipWhenFocused = if ($parts.Length -gt 10 -and [string]$parts[10] -eq '1') { $true } else { $false }
    $stateFile = if ($parts.Length -gt 11) { Decode-Text ([string]$parts[11]) } else { '' }
  } catch {
    Write-WorkerEvent 'error' $id 'bad-task'
    continue
  }

  try {
    if ($skipWhenFocused -and (Test-DshForeground $expectedExe $titleMarker)) {
      Write-WorkerEvent 'skipped' $id
      continue
    }

    if ($mode -eq 'once') {
      if (-not [DshReminderNative]::PlaySoundSync($sound)) {
        Write-WorkerEvent 'error' $id 'play-failed'
      } else {
        Write-WorkerEvent 'done' $id
      }
      continue
    }

    if ($mode -ne 'strong') {
      Write-WorkerEvent 'error' $id 'bad-mode'
      continue
    }
    if ([string]::IsNullOrWhiteSpace($sound) -or $durationMs -le 0 -or $soundMs -le 0 -or $intervalMs -le 0) {
      Write-WorkerEvent 'error' $id 'bad-timing'
      continue
    }

    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $deadline = $durationMs
    $lastInputBaseline = [DshReminderNative]::LastInputTime()
    if (-not [DshReminderNative]::PlaySoundSync($sound)) {
      Write-WorkerEvent 'error' $id 'play-failed'
      continue
    }
    Write-WorkerEvent 'first' $id
    $nextStart = $clock.ElapsedMilliseconds + $intervalMs
    $stoppedEarly = $false

    while ($true) {
      $now = $clock.ElapsedMilliseconds
      if ($now -ge $deadline) { break }
      if ($parentPid -gt 0 -and -not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) {
        [DshReminderNative]::StopSound()
        $stoppedEarly = $true
        break
      }

      $lastInput = [DshReminderNative]::LastInputTime()
      if ($lastInput -ne $lastInputBaseline) {
        $lastInputBaseline = $lastInput
        if ((Test-DshForeground $expectedExe $titleMarker) -and (Test-WorkPageActive $stateFile)) {
          [DshReminderNative]::StopSound()
          $clock.Stop()
          $stoppedEarly = $true
          break
        }
      }

      if ($now -ge $nextStart) {
        if (-not [DshReminderNative]::StartSound($sound)) {
          Write-WorkerEvent 'error' $id 'repeat-failed'
          $clock.Stop()
          $stoppedEarly = $true
          break
        }
        $nextStart = $clock.ElapsedMilliseconds + $soundMs + $intervalMs
      }

      $now = $clock.ElapsedMilliseconds
      if ($now -ge $deadline) { break }
      $sleepMs = 50
      $untilDue = $nextStart - $now
      if ($untilDue -gt 0 -and $untilDue -lt $sleepMs) { $sleepMs = [Math]::Max(1, [int]$untilDue) }
      Start-Sleep -Milliseconds ([int]$sleepMs)
    }

    if (-not $stoppedEarly) {
      $wait = $deadline - $clock.ElapsedMilliseconds
      if ($wait -gt 0) { Start-Sleep -Milliseconds ([int]$wait) }
    }
    [DshReminderNative]::StopSound()
    Write-WorkerEvent 'done' $id
  } catch {
    [DshReminderNative]::StopSound()
    Write-WorkerEvent 'error' $id ([string]$_.Exception.Message)
  }
}
