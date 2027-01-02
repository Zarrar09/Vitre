param([string]$Pids)
$want = $Pids.Split(',') | ForEach-Object { [int]$_ }
$ws = @{}; Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess,WorkingSetPrivate,PrivateBytes | Where-Object { $want -contains [int]$_.IDProcess } | ForEach-Object { $ws[[int]$_.IDProcess] = @([math]::Round($_.WorkingSetPrivate/1MB,1), [math]::Round($_.PrivateBytes/1MB,1)) }
$gpu = @{}; Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction SilentlyContinue | ForEach-Object { if ($_.Name -match '^pid_(\d+)_') { $id = [int]$matches[1]; if ($want -contains $id) { $gpu[$id] = [math]::Round([double]$gpu[$id] + $_.DedicatedUsage/1MB, 1) } } }
$want | ForEach-Object { "$_ $($ws[$_][0]) $($ws[$_][1]) $([double]$gpu[$_])" }
